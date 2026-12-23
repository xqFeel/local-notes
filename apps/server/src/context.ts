import { cpSync, existsSync, mkdirSync, statSync } from 'node:fs'
import type { Server } from 'node:http'
import { loadConfig, loadPreferences, savePreferences, type AppConfig } from './config'
import { ApiError } from './errors'
import { IndexService, type PathChange } from './index/index.service'
import { RealtimeHub } from './realtime'
import { ensureSeeded as seedFlowTemplates } from './services/flow-templates'
import { ImportsService } from './services/imports'
import { LinkedGroupsService } from './services/linked-groups'
import { join, resolve } from 'node:path'
import { canonicalAbsolutePath } from './vault/paths'
import { isSelfWrite } from './vault/writer'
import { VaultWatcher } from './watcher'

export class AppContext {
  readonly config: AppConfig
  readonly indexService: IndexService
  readonly linkedGroups: LinkedGroupsService
  readonly imports: ImportsService
  readonly realtime: RealtimeHub
  private watcher: VaultWatcher
  private started = false

  constructor() {
    this.config = loadConfig()
    this.indexService = new IndexService(this.config)
    this.linkedGroups = new LinkedGroupsService(this.config)
    this.realtime = new RealtimeHub()
    this.imports = new ImportsService(this.config, this.indexService, (changes) => {
      this.broadcastChanges(changes, false)
    })
    this.watcher = this.createWatcher()
  }

  private createWatcher(): VaultWatcher {
    return new VaultWatcher(this.config, {
      onPaths: async (paths) => {
        const changes = await this.indexService.indexPaths(paths)
        this.broadcastChanges(changes, true)
      },
      onReconcile: () => {
        this.indexService.startScan()
      },
    })
  }

  /** Carry shared code-preview assets (root assets/css, assets/js) into a new workspace. */
  private carryOverSharedAssets(fromVault: string, toVault: string): void {
    if (resolve(fromVault) === resolve(toVault)) return
    for (const dir of ['css', 'js']) {
      const source = join(fromVault, 'assets', dir)
      if (!existsSync(source)) continue
      try {
        const target = join(toVault, 'assets', dir)
        mkdirSync(target, { recursive: true })
        cpSync(source, target, { recursive: true, force: false, errorOnExist: false })
      } catch (error) {
        console.warn(
          `[server] failed to carry over assets/${dir} to new workspace:`,
          error instanceof Error ? error.message : String(error),
        )
      }
    }
  }

  /** Switch the active vault at runtime, persist it and rebuild the index. */
  async switchVault(rawPath: string): Promise<string> {
    let canonical: string
    try {
      canonical = canonicalAbsolutePath(rawPath)
    } catch (error) {
      throw new ApiError(
        400,
        'BAD_REQUEST',
        error instanceof Error ? error.message : 'invalid vault path',
      )
    }
    if (!existsSync(canonical)) {
      throw new ApiError(400, 'BAD_REQUEST', `vault does not exist: ${canonical}`)
    }
    if (!statSync(canonical).isDirectory()) {
      throw new ApiError(400, 'BAD_REQUEST', `vault is not a directory: ${canonical}`)
    }
    const previousVault = this.config.vault
    this.carryOverSharedAssets(previousVault, canonical)
    await this.watcher.stop()
    this.config.vault = canonical
    const preferences = loadPreferences(this.config)
    preferences.vault_path = canonical
    preferences.last_doc_path = null
    savePreferences(this.config, preferences)
    seedFlowTemplates(this.config)
    this.watcher = this.createWatcher()
    if (this.started && this.config.watchEnabled) this.watcher.start()
    await this.indexService.scanNow()
    this.realtime.publish({ type: 'graph.invalidated' })
    return canonical
  }

  broadcastChanges(changes: PathChange[], skipSelfWrites: boolean): void {
    const visible: PathChange[] = []
    const vault = resolve(this.config.vault)
    for (const change of changes) {
      if (skipSelfWrites) {
        const target = resolve(vault, ...change.path.split('/'))
        if (isSelfWrite(change.path, target)) continue
      }
      visible.push(change)
    }
    if (visible.length === 0) return
    if (visible.length === 1) {
      this.realtime.publish({ type: 'file.changed', ...visible[0] })
    } else {
      // Batch imports and bulk external syncs into one event per burst.
      this.realtime.publish({ type: 'files.changed', changes: visible })
    }
    this.realtime.publish({ type: 'graph.invalidated' })
  }

  start(server: Server): void {
    if (this.started) return
    this.started = true
    seedFlowTemplates(this.config)
    this.realtime.attach(server)
    if (this.config.watchEnabled) this.watcher.start()
    if (this.config.indexOnStartup) {
      this.indexService.startScan()
    }
  }

  async stop(): Promise<void> {
    if (!this.started) return
    this.started = false
    await this.watcher.stop()
    this.realtime.close()
  }
}

let current: AppContext | null = null

export function initContext(): AppContext {
  if (!current) current = new AppContext()
  return current
}

export function ctx(): AppContext {
  if (!current) throw new Error('application context is not initialized')
  return current
}
