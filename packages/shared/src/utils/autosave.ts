/**
 * Debounced, single-flight autosave scheduler.
 *
 * The controller only tracks dirty state and timing; the actual Markdown
 * export + HTTP write is supplied by the caller through `save`. It never
 * touches React state, so silent autosave stays off the interaction path.
 */
export type AutosaveOutcome = 'saved' | 'skipped' | 'conflict' | 'error'

export interface AutosaveControllerOptions {
  save: () => Promise<AutosaveOutcome>
  debounceMs?: number
  maxWaitMs?: number
  retryDelaysMs?: number[]
  onRetryExhausted?: () => void
}

export interface AutosaveConfig {
  enabled?: boolean
  debounceMs?: number
}

const DEFAULT_DEBOUNCE_MS = 1500
const DEFAULT_MAX_WAIT_MS = 8000
const DEFAULT_RETRY_DELAYS_MS = [2000, 5000, 10000]

export class AutosaveController {
  private readonly saveFn: () => Promise<AutosaveOutcome>
  private debounceMs: number
  private readonly maxWaitMs: number
  private readonly retryDelaysMs: number[]
  private readonly onRetryExhausted?: () => void

  private enabled = true
  private paused = false
  private dirty = false
  private inFlight = false
  private retryIndex = 0
  private firstDirtyAt = 0
  private timer: number | undefined
  private currentRun: Promise<void> | null = null
  private generation = 0

  constructor(options: AutosaveControllerOptions) {
    this.saveFn = options.save
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
    this.maxWaitMs = options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS
    this.retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS
    this.onRetryExhausted = options.onRetryExhausted
  }

  get isDirty(): boolean {
    return this.dirty
  }

  get isPaused(): boolean {
    return this.paused
  }

  configure(config: AutosaveConfig): void {
    if (config.debounceMs !== undefined && config.debounceMs > 0) {
      this.debounceMs = config.debounceMs
    }
    if (config.enabled !== undefined && config.enabled !== this.enabled) {
      this.enabled = config.enabled
      if (!this.enabled) {
        this.clearTimer()
      } else if (this.dirty && !this.paused && !this.inFlight) {
        if (this.firstDirtyAt === 0) this.firstDirtyAt = this.now()
        this.scheduleNext()
      }
    }
  }

  markDirty(): void {
    this.dirty = true
    if (!this.enabled || this.paused) return
    if (this.firstDirtyAt === 0) this.firstDirtyAt = this.now()
    if (this.inFlight) return
    this.scheduleNext()
  }

  pause(): void {
    this.paused = true
    this.clearTimer()
  }

  resume(): void {
    this.paused = false
    if (this.dirty && this.enabled && !this.inFlight) {
      if (this.firstDirtyAt === 0) this.firstDirtyAt = this.now()
      this.scheduleNext()
    }
  }

  /** Clear pending work after the document is known to be in sync again. */
  clear(): void {
    this.generation += 1
    this.clearTimer()
    this.dirty = false
    this.paused = false
    this.retryIndex = 0
    this.firstDirtyAt = 0
  }

  /** Trigger a save immediately (lifecycle flush). */
  flush(): Promise<void> {
    this.clearTimer()
    if (!this.enabled || this.paused || !this.dirty) return Promise.resolve()
    if (this.inFlight && this.currentRun) return this.currentRun
    return this.run()
  }

  /** Skip the remaining backoff wait, e.g. when the network comes back. */
  retryNow(): void {
    if (!this.dirty || this.paused || !this.enabled || this.inFlight) return
    this.firstDirtyAt = this.now()
    void this.flush()
  }

  dispose(): void {
    this.generation += 1
    this.clearTimer()
    this.dirty = false
    this.paused = false
  }

  private now(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now()
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      window.clearTimeout(this.timer)
      this.timer = undefined
    }
  }

  private schedule(delayMs: number): void {
    this.clearTimer()
    this.timer = window.setTimeout(
      () => {
        this.timer = undefined
        void this.flush()
      },
      Math.max(0, delayMs),
    )
  }

  private scheduleNext(): void {
    const elapsed = this.now() - this.firstDirtyAt
    const delay = Math.max(0, Math.min(this.debounceMs, this.maxWaitMs - elapsed))
    this.schedule(delay)
  }

  private run(): Promise<void> {
    this.inFlight = true
    this.dirty = false
    this.firstDirtyAt = 0
    const gen = this.generation
    const task = (async () => {
      let outcome: AutosaveOutcome = 'error'
      try {
        outcome = await this.saveFn()
      } catch {
        outcome = 'error'
      }
      this.inFlight = false
      this.currentRun = null
      if (gen !== this.generation) return

      if (outcome === 'conflict') {
        this.paused = true
        this.dirty = true
        return
      }
      if (outcome === 'error') {
        this.dirty = true
        if (this.retryIndex < this.retryDelaysMs.length) {
          const delay = this.retryDelaysMs[this.retryIndex] ?? 0
          this.retryIndex += 1
          if (this.enabled && !this.paused) this.schedule(delay)
          return
        }
        this.retryIndex = 0
        this.onRetryExhausted?.()
        return
      }

      this.retryIndex = 0
      if (this.dirty && this.enabled && !this.paused) {
        if (this.firstDirtyAt === 0) this.firstDirtyAt = this.now()
        this.scheduleNext()
      }
    })()
    this.currentRun = task
    return task
  }
}
