import { watch, type FSWatcher } from 'chokidar'
import { relative, resolve, sep } from 'node:path'
import type { AppConfig } from './config'
import { isInside, isMarkdownName } from './vault/paths'

const STORM_WINDOW_MS = 5000
const STORM_THRESHOLD = 500

export interface WatcherCallbacks {
  onPaths: (paths: string[]) => void | Promise<void>
  onReconcile: () => void | Promise<void>
}

export class VaultWatcher {
  private readonly config: AppConfig
  private readonly callbacks: WatcherCallbacks
  private watcher: FSWatcher | null = null
  private timer: NodeJS.Timeout | null = null
  private pending = new Map<string, number>()
  private events: number[] = []
  private storm = false
  private lastReconcile = Date.now()
  private started = false
  private readonly root: string
  private readonly ignored: Set<string>

  constructor(config: AppConfig, callbacks: WatcherCallbacks) {
    this.config = config
    this.callbacks = callbacks
    this.root = resolve(config.vault)
    this.ignored = new Set([...config.ignoreDirs, '.notes', 'assets'])
  }

  private isIgnoredPath(rawPath: string): boolean {
    const resolved = resolve(rawPath)
    if (!isInside(this.root, resolved)) return true
    const rel = relative(this.root, resolved)
    if (!rel) return true
    const parts = rel.split(sep)
    if (parts.some((part) => this.ignored.has(part))) return true
    return !isMarkdownName(parts[parts.length - 1])
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.lastReconcile = Date.now()
    const ignoredDirs = this.ignored
    this.watcher = watch(this.root, {
      ignoreInitial: true,
      persistent: true,
      awaitWriteFinish: false,
      ignored: (rawPath: string) => {
        const resolved = resolve(rawPath)
        if (!isInside(this.root, resolved)) return false
        const rel = relative(this.root, resolved)
        if (!rel) return false
        const parts = rel.split(sep)
        return parts.some((part) => ignoredDirs.has(part))
      },
    })
    this.watcher.on('add', (path: string) => this.record(path))
    this.watcher.on('change', (path: string) => this.record(path))
    this.watcher.on('unlink', (path: string) => this.record(path))
    this.watcher.on('error', () => {
      // Chokidar errors are non-fatal; the reconcile loop retries periodically.
    })
    this.timer = setInterval(() => {
      void this.tick()
    }, 100)
  }

  async stop(): Promise<void> {
    if (!this.started) return
    this.started = false
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    if (this.watcher) {
      const watcher = this.watcher
      this.watcher = null
      try {
        await watcher.close()
      } catch {
        // Ignore close failure.
      }
    }
  }

  private record(rawPath: string): void {
    const path = resolve(rawPath)
    if (this.isIgnoredPath(path)) return
    const now = Date.now()
    this.pending.set(path, now)
    this.events.push(now)
    const cutoff = now - STORM_WINDOW_MS
    while (this.events.length > 0 && this.events[0] < cutoff) this.events.shift()
    if (this.events.length >= STORM_THRESHOLD) {
      this.storm = true
      this.pending.clear()
    }
  }

  private async tick(): Promise<void> {
    if (!this.started) return
    const now = Date.now()
    let reconcile = false
    if (this.storm) {
      this.storm = false
      reconcile = true
    } else if (
      this.config.reconcileSeconds > 0 &&
      now - this.lastReconcile >= this.config.reconcileSeconds * 1000
    ) {
      reconcile = true
    }

    if (reconcile) {
      this.lastReconcile = now
      this.pending.clear()
      try {
        await this.callbacks.onReconcile()
      } catch {
        // Keep watching after a failed reconcile.
      }
    }

    const debounce = Math.max(50, this.config.watchDebounceMs)
    const due: string[] = []
    for (const [path, stamp] of this.pending) {
      if (now - stamp >= debounce) {
        this.pending.delete(path)
        due.push(path)
      }
    }
    if (due.length > 0) {
      try {
        await this.callbacks.onPaths(due)
      } catch {
        // Keep watching after a failed indexing pass.
      }
    }
  }
}
