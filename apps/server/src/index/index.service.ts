import {
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
} from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { AppConfig } from '../config'
import { PARSE_VERSION, parseMarkdown } from '../vault/parser'
import { isInside, isMarkdownName } from '../vault/paths'
import { sha256Bytes } from '../vault/writer'
import { all, connect, get, removeDbFiles, run, type Db } from './db'
import {
  deleteDocument,
  replaceDocument,
  resolveAllUnresolved,
} from './repository'
import { ensureSchema, getMeta, setMeta } from './schema'
import { invalidateTreeCache } from '../vault/treeCache'

interface ExistingRow {
  id: number
  path: string
  mtime_ns: number
  size: number
  content_hash: string | null
  parse_version: number
}

export interface IndexStatus {
  state: string
  total: number
  processed: number
  errors: number
  error_samples: string[]
  started_at: string | null
  finished_at: string | null
  last_full_rebuild_at: string | null
}

export interface PathChange {
  path: string
  change: 'created' | 'modified' | 'deleted'
}

const SCAN_STATES = new Set(['scanning', 'rebuilding'])

function nowIso(): string {
  return new Date().toISOString()
}

function withTransaction<T>(db: Db, work: () => T): T {
  db.exec('BEGIN')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // Ignore rollback failures.
    }
    throw error
  }
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolvePromise) => setImmediate(resolvePromise))
}

const INDEX_BATCH_SIZE = 50

function refreshQueryPlannerStats(db: Db, forceAnalyze = false): void {
  try {
    if (forceAnalyze || getMeta(db, 'stats_ready') !== '1') {
      db.exec('ANALYZE')
      setMeta(db, 'stats_ready', '1')
    } else {
      db.exec('PRAGMA optimize')
    }
  } catch {
    // Query planner statistics are advisory; indexing should still succeed.
  }
}

export class IndexService {
  private readonly config: AppConfig
  private state = 'idle'
  private total = 0
  private processed = 0
  private errors: string[] = []
  private errorSamples: string[] = []
  private startedAt: string | null = null
  private finishedAt: string | null = null
  private lastFullRebuildAt: string | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(config: AppConfig) {
    this.config = config
  }

  status(): IndexStatus {
    return {
      state: this.state,
      total: this.total,
      processed: this.processed,
      errors: this.errors.length,
      error_samples: [...this.errorSamples],
      started_at: this.startedAt,
      finished_at: this.finishedAt,
      last_full_rebuild_at: this.lastFullRebuildAt,
    }
  }

  private reserve(state: string): boolean {
    if (SCAN_STATES.has(this.state)) return false
    this.state = state
    this.total = 0
    this.processed = 0
    this.errors = []
    this.errorSamples = []
    this.startedAt = nowIso()
    this.finishedAt = null
    return true
  }

  private finish(state = 'idle'): void {
    this.state = state
    this.finishedAt = nowIso()
  }

  private progress(total?: number, processed?: number): void {
    if (total !== undefined) this.total = total
    if (processed !== undefined) this.processed = processed
  }

  private recordError(message: string): void {
    this.errors.push(message)
    if (this.errorSamples.length < 10) this.errorSamples.push(message)
  }

  private enqueue<T>(work: () => Promise<T> | T): Promise<T> {
    const next = this.queue.then(work, work)
    this.queue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  startScan(): boolean {
    if (!this.reserve('scanning')) return false
    void this.enqueue(async () => {
      try {
        await this.incrementalScan()
      } catch (error) {
        this.recordError(error instanceof Error ? error.message : String(error))
        this.finish('error')
        return
      }
      this.finish('idle')
    })
    return true
  }

  rebuildAsync(): boolean {
    if (!this.reserve('rebuilding')) return false
    void this.enqueue(async () => {
      try {
        await this.fullRebuild()
      } catch (error) {
        this.recordError(error instanceof Error ? error.message : String(error))
        this.finish('error')
        return
      }
      this.lastFullRebuildAt = nowIso()
      this.finish('idle')
    })
    return true
  }

  /** Run a scan and wait for it (used after import). */
  async scanNow(): Promise<IndexStatus> {
    if (this.reserve('scanning')) {
      await this.enqueue(async () => {
        try {
          await this.incrementalScan()
        } catch (error) {
          this.recordError(error instanceof Error ? error.message : String(error))
          this.finish('error')
          return
        }
        this.finish('idle')
      })
    } else {
      await this.queue
    }
    return this.status()
  }

  async indexPaths(paths: string[]): Promise<PathChange[]> {
    return this.enqueue(() => this.indexPathsInternal(paths))
  }

  private iterMarkdownFiles(): string[] {
    const vault = resolve(this.config.vault)
    const ignored = new Set([...this.config.ignoreDirs, '.notes', 'assets'])
    const files: string[] = []

    const walk = (directory: string): void => {
      let entries
      try {
        entries = readdirSync(directory, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue
        const full = join(directory, entry.name)
        if (entry.isDirectory()) {
          if (ignored.has(entry.name)) continue
          walk(full)
        } else if (entry.isFile() && isMarkdownName(entry.name)) {
          files.push(full)
        }
      }
    }
    walk(vault)
    return files
  }

  private indexFileIfChanged(
    db: Db,
    file: string,
    rel: string,
    existing: ExistingRow | undefined,
    onCollectionChanged?: () => void,
  ): boolean {
    const stat = statSync(file, { bigint: true })
    const mtimeNs = stat.mtimeNs
    const size = Number(stat.size)
    if (
      existing &&
      Number(existing.mtime_ns) === Number(mtimeNs) &&
      Number(existing.size) === size &&
      Number(existing.parse_version) === PARSE_VERSION
    ) {
      return false
    }

    const data = readFileSync(file)
    const digest = sha256Bytes(data)
    if (
      existing &&
      existing.content_hash === digest &&
      Number(existing.size) === size &&
      Number(existing.parse_version) === PARSE_VERSION
    ) {
      run(db, 'UPDATE documents SET mtime_ns = ? WHERE id = ?', [mtimeNs, Number(existing.id)])
      return true
    }

    const text = data.toString('utf8')
    const parsed = parseMarkdown(text, rel)
    replaceDocument(db, parsed, {
      mtimeNs: mtimeNs as unknown as number,
      size,
      contentHash: digest,
      vaultRoot: this.config.vault,
      onDuplicateRemoved: onCollectionChanged,
    })
    return true
  }

  private async incrementalScan(): Promise<void> {
    const db = connect(this.config.indexDbPath)
    try {
      ensureSchema(db)
      setMeta(db, 'vault_path', this.config.vault)
      const vaultRoot = resolve(this.config.vault)
      const files = this.iterMarkdownFiles()
      const fileEntries = files.map((file) => ({
        file,
        rel: relative(vaultRoot, resolve(file)).split(sep).join('/'),
      }))
      this.progress(fileEntries.length, 0)

      const existingRows = all<ExistingRow>(
        db,
        'SELECT id, path, mtime_ns, size, content_hash, parse_version FROM documents',
      )
      const existing = new Map(existingRows.map((row) => [row.path, row]))
      const seen = new Set(fileEntries.map((entry) => entry.rel))
      let pendingChanges = 0
      let processed = 0

      db.exec('BEGIN')
      try {
        // Delete missing rows first so moved files do not collide on note_id.
        for (const path of existing.keys()) {
          if (!seen.has(path)) deleteDocument(db, path)
        }

        for (const { file, rel } of fileEntries) {
          try {
            if (this.indexFileIfChanged(db, file, rel, existing.get(rel))) {
              pendingChanges += 1
              if (pendingChanges >= 50) {
                db.exec('COMMIT')
                db.exec('BEGIN')
                pendingChanges = 0
              }
            }
          } catch (error) {
            this.recordError(`${rel}: ${error instanceof Error ? error.message : String(error)}`)
          }
          processed += 1
          if (processed % 25 === 0) {
            this.progress(undefined, processed)
            await yieldToEventLoop()
          }
        }

        resolveAllUnresolved(db)
        setMeta(db, 'last_full_scan_at', nowIso())
        db.exec('COMMIT')
      } catch (error) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignore rollback failure.
        }
        throw error
      }
      refreshQueryPlannerStats(db)
      invalidateTreeCache()
      this.progress(files.length, files.length)
    } finally {
      db.close()
    }
  }

  private async indexPathsInternal(paths: string[]): Promise<PathChange[]> {
    const results: PathChange[] = []
    let collectionChanged = false
    const vault = resolve(this.config.vault)
    const db = connect(this.config.indexDbPath)
    try {
      ensureSchema(db)
      const items = new Map<string, { path: string; rel: string }>()
      for (const raw of paths) {
        const path = resolve(raw)
        if (!isInside(vault, path)) continue
        const relRaw = relative(vault, path)
        if (!relRaw || isAbsolute(relRaw)) continue
        const rel = relRaw.split(sep).join('/')
        if (!isMarkdownName(path)) continue
        items.set(rel, { path, rel })
      }

      // Process deletions first: a moved file may arrive as add + unlink in
      // the same batch, and indexing the new path first would see the old
      // row's note_id as a duplicate.
      const deletions: Array<{ path: string; rel: string }> = []
      const present: Array<{ path: string; rel: string }> = []
      for (const item of items.values()) {
        let isFile = false
        try {
          isFile = existsSync(item.path) && statSync(item.path).isFile()
        } catch {
          isFile = false
        }
        if (isFile) present.push(item)
        else deletions.push(item)
      }

      if (deletions.length > 0) {
        withTransaction(db, () => {
          for (const item of deletions) {
            if (deleteDocument(db, item.rel)) {
              results.push({ path: item.rel, change: 'deleted' })
            }
          }
        })
      }

      for (let offset = 0; offset < present.length; offset += INDEX_BATCH_SIZE) {
        const batch = present.slice(offset, offset + INDEX_BATCH_SIZE)
        withTransaction(db, () => {
          for (const item of batch) {
            try {
              const row = get<ExistingRow>(
                db,
                'SELECT id, path, mtime_ns, size, content_hash, parse_version FROM documents WHERE path = ?',
                [item.rel],
              )
              const changed = this.indexFileIfChanged(
                db,
                item.path,
                item.rel,
                row,
                () => {
                  collectionChanged = true
                },
              )
              if (changed) {
                results.push({ path: item.rel, change: row ? 'modified' : 'created' })
              }
            } catch (error) {
              this.recordError(
                `${item.rel}: ${error instanceof Error ? error.message : String(error)}`,
              )
            }
          }
        })
        if (offset + INDEX_BATCH_SIZE < present.length) await yieldToEventLoop()
      }

      // Only a created/deleted path (including stale duplicate rows cleaned up
      // while replacing a document) can change how unresolved links resolve.
      const shouldResolve =
        collectionChanged || results.some((item) => item.change !== 'modified')
      if (shouldResolve) {
        withTransaction(db, () => {
          resolveAllUnresolved(db)
        })
      }
      if (results.length > 0) {
        refreshQueryPlannerStats(db)
        invalidateTreeCache()
      }
    } finally {
      db.close()
    }
    return results
  }

  private async fullRebuild(): Promise<void> {
    const tempPath = `${this.config.indexDbPath}.rebuild`
    removeDbFiles(tempPath, true)
    const db = connect(tempPath)
    try {
      ensureSchema(db)
      setMeta(db, 'vault_path', this.config.vault)
      const files = this.iterMarkdownFiles()
      this.progress(files.length, 0)
      let processed = 0
      db.exec('BEGIN')
      try {
        for (const file of files) {
          const rel = relative(resolve(this.config.vault), resolve(file)).split(sep).join('/')
          try {
            const stat = statSync(file, { bigint: true })
            const data = readFileSync(file)
            const parsed = parseMarkdown(data.toString('utf8'), rel)
            replaceDocument(db, parsed, {
              mtimeNs: stat.mtimeNs as unknown as number,
              size: Number(stat.size),
              contentHash: sha256Bytes(data),
              vaultRoot: this.config.vault,
            })
            if (processed % 50 === 0) {
              db.exec('COMMIT')
              db.exec('BEGIN')
            }
          } catch (error) {
            this.recordError(`${rel}: ${error instanceof Error ? error.message : String(error)}`)
          }
          processed += 1
          if (processed % 25 === 0) {
            this.progress(undefined, processed)
            await yieldToEventLoop()
          }
        }
        resolveAllUnresolved(db)
        setMeta(db, 'last_full_scan_at', nowIso())
        db.exec('COMMIT')
      } catch (error) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignore rollback failure.
        }
        throw error
      }
      refreshQueryPlannerStats(db, true)
      this.progress(files.length, files.length)
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    } finally {
      db.close()
    }

    removeDbFiles(this.config.indexDbPath, false)
    let lastError: unknown = null
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        renameSync(tempPath, this.config.indexDbPath)
        invalidateTreeCache()
        return
      } catch (error) {
        lastError = error
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 50))
      }
    }
    removeDbFiles(tempPath, true)
    throw new Error(
      `could not replace index database: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    )
  }
}
