import { AutosaveController, type AutosaveOutcome } from '@local-notes/shared'
import { linkedGroupsApi } from '@/modules/folder-import'
import { fetchFlowFile, saveFlowFile, type FlowDocument } from '../api/flows'

export interface FlowSaveStatus {
  saving: boolean
  dirty: boolean
  error: string | null
  conflict: boolean
  hasSaved: boolean
}

export interface FlowSaveSessionOptions {
  path: string
  isLinked: boolean
  groupId?: string
  baseHash: string
  readOnly: boolean
  onStatus: (status: FlowSaveStatus) => void
}

function isConflictError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return /changed on disk|conflict|HTTP 409/i.test(error.message)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '保存 Flow 失败'
}

/**
 * One autosave lifecycle per loaded Flow document. The session owns its own
 * baseline hash and pending snapshot so switching files cannot leak writes
 * between documents or drop trailing edits while a request is in flight.
 */
export class FlowSaveSession {
  private readonly path: string
  private readonly isLinked: boolean
  private readonly groupId?: string
  private readOnly: boolean
  private readonly listener: (status: FlowSaveStatus) => void
  private readonly controller: AutosaveController

  private baseHash: string
  private pendingSnapshot: FlowDocument | null = null
  private inFlightPromise: Promise<void> | null = null
  private lastSaveError: string | null = null
  private cancelled = false
  private disposed = false
  private status: FlowSaveStatus = {
    saving: false,
    dirty: false,
    error: null,
    conflict: false,
    hasSaved: false,
  }

  constructor(options: FlowSaveSessionOptions) {
    this.path = options.path
    this.isLinked = options.isLinked
    this.groupId = options.groupId
    this.baseHash = options.baseHash
    this.readOnly = options.readOnly
    this.listener = options.onStatus
    this.controller = new AutosaveController({
      debounceMs: 1000,
      maxWaitMs: 8000,
      retryDelaysMs: [2000, 5000, 10000],
      save: () => this.performSave(),
      onRetryExhausted: () => {
        if (this.cancelled || this.disposed) return
        this.emit({
          saving: false,
          dirty: true,
          error: this.lastSaveError ?? '保存 Flow 失败，请稍后重试',
        })
      },
    })
  }

  getStatus(): FlowSaveStatus {
    return this.status
  }

  hasUnsavedChanges(): boolean {
    if (this.readOnly || this.cancelled) return false
    return (
      this.pendingSnapshot !== null ||
      this.controller.isDirty ||
      this.status.dirty ||
      this.status.conflict
    )
  }

  setReadOnly(value: boolean): void {
    if (this.readOnly === value) return
    this.readOnly = value
    if (value) {
      this.pendingSnapshot = null
      this.controller.clear()
      this.emit({
        saving: false,
        dirty: false,
        error: null,
        conflict: false,
      })
    } else {
      this.controller.resume()
    }
  }

  markDirty(snapshot: FlowDocument): void {
    if (this.readOnly || this.cancelled || this.disposed) return
    this.pendingSnapshot = snapshot
    if (!this.status.dirty) this.emit({ dirty: true })
    this.controller.markDirty()
  }

  retryNow(): void {
    if (this.cancelled || this.disposed || this.readOnly) return
    this.controller.retryNow()
  }

  /**
   * Flush the pending snapshot and any trailing edit that landed while the
   * request was in flight. Resolves false when a conflict or persistent error
   * prevents reaching a clean state.
   */
  async flushAll(): Promise<boolean> {
    if (this.readOnly || this.cancelled) return true
    for (let pass = 0; pass < 5; pass += 1) {
      if (this.status.conflict) return false
      if (!this.controller.isDirty && !this.pendingSnapshot) return true
      if (this.controller.isPaused) return false
      await this.controller.flush()
      if (this.cancelled) return true
      if (this.status.conflict) return false
      if (this.status.error) return false
      if (!this.pendingSnapshot && !this.controller.isDirty) return true
    }
    return !this.status.error && !this.status.conflict
  }

  /** Pause scheduled saves and wait for an in-flight request before deleting. */
  async pauseAndWait(): Promise<void> {
    this.controller.pause()
    if (this.inFlightPromise) await this.inFlightPromise
  }

  resume(): void {
    if (this.cancelled || this.disposed) return
    this.controller.resume()
  }

  /** Stop future saves and wait for nothing; used before deleting/reloading. */
  cancel(): void {
    this.cancelled = true
    this.pendingSnapshot = null
    this.controller.pause()
    this.controller.dispose()
  }

  dispose(): void {
    this.disposed = true
    this.controller.dispose()
  }

  /** Replace the disk copy with the current local snapshot after a 409 conflict. */
  async overwriteWithLocal(): Promise<boolean> {
    if (this.readOnly || this.cancelled || this.disposed) return true
    const snapshot = this.pendingSnapshot
    if (!snapshot) {
      this.controller.clear()
      this.emit({ saving: false, dirty: false, error: null, conflict: false })
      return true
    }
    this.emit({ saving: true, error: null })
    try {
      const latestHash = await this.fetchLatestBaseHash()
      const hash = await this.writeSnapshot(snapshot, latestHash)
      this.baseHash = hash
      if (this.pendingSnapshot === snapshot) this.pendingSnapshot = null
      this.controller.clear()
      const stillDirty = this.pendingSnapshot !== null
      if (stillDirty) this.controller.markDirty()
      this.emit({
        saving: false,
        dirty: stillDirty,
        error: null,
        conflict: false,
        hasSaved: true,
      })
      return true
    } catch (error) {
      if (isConflictError(error)) {
        this.emit({
          saving: false,
          dirty: true,
          error: '文件已在磁盘上被修改，存在保存冲突',
          conflict: true,
        })
        return false
      }
      const message = errorMessage(error)
      this.lastSaveError = message
      this.emit({
        saving: false,
        dirty: true,
        error: message,
        conflict: this.status.conflict,
      })
      return false
    }
  }

  private emit(patch: Partial<FlowSaveStatus>): void {
    const next: FlowSaveStatus = { ...this.status, ...patch }
    const changed =
      next.saving !== this.status.saving ||
      next.dirty !== this.status.dirty ||
      next.error !== this.status.error ||
      next.conflict !== this.status.conflict ||
      next.hasSaved !== this.status.hasSaved
    this.status = next
    if (changed && !this.disposed) this.listener(next)
  }

  private async fetchLatestBaseHash(): Promise<string> {
    if (this.isLinked && this.groupId) {
      const linked = await linkedGroupsApi.readFile(this.groupId, this.path)
      if (linked.kind !== 'flow') throw new Error('文件不是有效的 Flow 文档')
      return linked.hash
    }
    const response = await fetchFlowFile(this.path)
    return response.hash
  }

  private async writeSnapshot(snapshot: FlowDocument, baseHash: string): Promise<string> {
    if (this.isLinked && this.groupId) {
      const response = await linkedGroupsApi.writeContent(this.groupId, {
        path: this.path,
        flow: snapshot,
        base_hash: baseHash,
      })
      if (response.kind !== 'flow') throw new Error('文件不是有效的 Flow 文档')
      return response.hash
    }
    const response = await saveFlowFile(this.path, snapshot, baseHash)
    return response.hash
  }

  private async performSave(): Promise<AutosaveOutcome> {
    if (this.cancelled || this.disposed || this.readOnly) return 'skipped'
    const snapshot = this.pendingSnapshot
    if (!snapshot) return 'skipped'
    this.emit({ saving: true, error: null })

    const run = (async (): Promise<AutosaveOutcome> => {
      try {
        const hash = await this.writeSnapshot(snapshot, this.baseHash)
        if (this.cancelled || this.disposed) return 'skipped'
        this.baseHash = hash
        if (this.pendingSnapshot === snapshot) this.pendingSnapshot = null
        const stillDirty = this.pendingSnapshot !== null || this.controller.isDirty
        this.lastSaveError = null
        this.emit({
          saving: false,
          dirty: stillDirty,
          error: null,
          conflict: false,
          hasSaved: true,
        })
        return 'saved'
      } catch (error) {
        if (this.cancelled || this.disposed) return 'skipped'
        if (isConflictError(error)) {
          this.emit({
            saving: false,
            dirty: true,
            error: '文件已在磁盘上被修改，存在保存冲突',
            conflict: true,
          })
          return 'conflict'
        }
        const message = errorMessage(error)
        this.lastSaveError = message
        this.emit({
          saving: false,
          dirty: true,
          error: message,
          conflict: false,
        })
        return 'error'
      }
    })()

    const tracked = run.then(
      () => undefined,
      () => undefined,
    )
    this.inFlightPromise = tracked
    void tracked.finally(() => {
      if (this.inFlightPromise === tracked) this.inFlightPromise = null
    })
    return run
  }
}
