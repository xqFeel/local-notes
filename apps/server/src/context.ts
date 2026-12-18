import type { Server } from 'node:http'
import { loadConfig, type AppConfig } from './config'
import { IndexService, type PathChange } from './index/index.service'
import { RealtimeHub } from './realtime'
import { ensureSeeded as seedFlowTemplates } from './services/flow-templates'
import { ImportsService } from './services/imports'
import { LinkedGroupsService } from './services/linked-groups'
import { resolve } from 'node:path'
import { isSelfWrite } from './vault/writer'
import { VaultWatcher } from './watcher'

export class AppContext {
  readonly config: AppConfig
  readonly indexService: IndexService
  readonly linkedGroups: LinkedGroupsService
  readonly imports: ImportsService
  readonly realtime: RealtimeHub
  readonly watcher: VaultWatcher
  private started = false

  constructor() {
    this.config = loadConfig()
    this.indexService = new IndexService(this.config)
    this.linkedGroups = new LinkedGroupsService(this.config)
    this.realtime = new RealtimeHub()
    this.imports = new ImportsService(this.config, this.indexService, (changes) => {
      this.broadcastChanges(changes, false)
    })
    this.watcher = new VaultWatcher(this.config, {
      onPaths: async (paths) => {
        const changes = await this.indexService.indexPaths(paths)
        this.broadcastChanges(changes, true)
      },
      onReconcile: () => {
        this.indexService.startScan()
      },
    })
  }

  broadcastChanges(changes: PathChange[], skipSelfWrites: boolean): void {
    let visible = false
    const vault = resolve(this.config.vault)
    for (const change of changes) {
      if (skipSelfWrites) {
        const target = resolve(vault, ...change.path.split('/'))
        if (isSelfWrite(change.path, target)) continue
      }
      visible = true
      this.realtime.publish({ type: 'file.changed', ...change })
    }
    if (visible) this.realtime.publish({ type: 'graph.invalidated' })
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
