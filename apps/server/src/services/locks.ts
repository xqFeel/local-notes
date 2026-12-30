import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AppConfig } from '../config'
import { ApiError } from '../errors'
import { normalizeRelPath, PathError, resolveInRoot } from '../vault/paths'
import { atomicWriteText } from '../vault/writer'

export interface VaultLock {
  path: string
  locked_at: string
}

interface LockStoreFile {
  version: number
  locks: VaultLock[]
  unlocks?: string[]
}

interface LockState {
  locks: VaultLock[]
  unlocks: string[]
}

function pathKey(value: string): string {
  return process.platform === 'win32' ? value.toLowerCase() : value
}

function isSameOrInside(parent: string, path: string): boolean {
  const parentKey = pathKey(parent)
  const pathKeyValue = pathKey(path)
  return pathKeyValue === parentKey || pathKeyValue.startsWith(`${parentKey}/`)
}

/**
 * Path-based locks stored in the vault `.notes/locks.json`.
 *
 * The most specific record along a path wins: a lock on a folder applies to
 * all descendants, and explicitly unlocking a descendant stores an unlock
 * override so other siblings remain locked. Lock records themselves are never
 * rewritten when a parent is locked/unlocked, so independently locked files
 * survive parent/folder lock changes.
 */
export class VaultLocksService {
  private readonly config: AppConfig
  private storeCache: {
    path: string
    mtimeMs: number
    size: number
    state: LockState
  } | null = null

  constructor(config: AppConfig) {
    this.config = config
  }

  private storePath(): string {
    return join(this.config.vault, '.notes', 'locks.json')
  }

  private normalize(rawPath: string): string {
    try {
      return normalizeRelPath(rawPath)
    } catch (error) {
      throw new ApiError(
        400,
        'INVALID_PATH',
        error instanceof Error ? error.message : String(error),
      )
    }
  }

  private parseLocks(parsed: unknown): VaultLock[] {
    const raw = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { locks?: unknown }).locks)
        ? ((parsed as { locks: unknown[] }).locks)
        : []
    const seen = new Set<string>()
    const locks: VaultLock[] = []
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      if (typeof record.path !== 'string' || !record.path) continue
      let rel: string
      try {
        rel = normalizeRelPath(record.path)
      } catch {
        continue
      }
      const key = pathKey(rel)
      if (seen.has(key)) continue
      seen.add(key)
      locks.push({
        path: rel,
        locked_at:
          typeof record.locked_at === 'string'
            ? record.locked_at
            : new Date().toISOString(),
      })
    }
    return locks
  }

  private parseUnlocks(parsed: unknown): string[] {
    const raw =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as { unlocks?: unknown }).unlocks
        : undefined
    if (!Array.isArray(raw)) return []
    const seen = new Set<string>()
    const unlocks: string[] = []
    for (const item of raw) {
      const value =
        typeof item === 'string'
          ? item
          : item && typeof item === 'object' && typeof (item as { path?: unknown }).path === 'string'
            ? ((item as { path: string }).path)
            : null
      if (!value) continue
      let rel: string
      try {
        rel = normalizeRelPath(value)
      } catch {
        continue
      }
      const key = pathKey(rel)
      if (seen.has(key)) continue
      seen.add(key)
      unlocks.push(rel)
    }
    return unlocks
  }

  private load(): LockState {
    const path = this.storePath()
    let stat
    try {
      stat = statSync(path)
    } catch {
      this.storeCache = null
      return { locks: [], unlocks: [] }
    }
    const cached = this.storeCache
    if (
      cached &&
      cached.path === path &&
      cached.mtimeMs === stat.mtimeMs &&
      cached.size === stat.size
    ) {
      return {
        locks: cached.state.locks.map((lock) => ({ ...lock })),
        unlocks: [...cached.state.unlocks],
      }
    }
    let state: LockState
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      state = {
        locks: this.parseLocks(parsed),
        unlocks: this.parseUnlocks(parsed),
      }
    } catch {
      this.storeCache = null
      return { locks: [], unlocks: [] }
    }
    this.storeCache = { path, mtimeMs: stat.mtimeMs, size: stat.size, state }
    return {
      locks: state.locks.map((lock) => ({ ...lock })),
      unlocks: [...state.unlocks],
    }
  }

  private save(state: LockState): void {
    const file: LockStoreFile = {
      version: 2,
      locks: state.locks,
      unlocks: state.unlocks,
    }
    const path = this.storePath()
    mkdirSync(dirname(path), { recursive: true })
    atomicWriteText(path, JSON.stringify(file, null, 2) + '\n')
    try {
      const stat = statSync(path)
      this.storeCache = {
        path,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        state: {
          locks: state.locks.map((lock) => ({ ...lock })),
          unlocks: [...state.unlocks],
        },
      }
    } catch {
      this.storeCache = null
    }
  }

  list(): { items: VaultLock[]; unlocks: string[] } {
    const state = this.load()
    return { items: state.locks, unlocks: state.unlocks }
  }

  /** Most specific lock/unlock record covering `rel`; locks win ties. */
  private effectiveState(rel: string): { locked: boolean; lockPath: string | null } {
    const { locks, unlocks } = this.load()
    let bestLength = -1
    let lockPath: string | null = null
    for (const lock of locks) {
      if (!isSameOrInside(lock.path, rel)) continue
      const length = pathKey(lock.path).length
      if (length > bestLength) {
        bestLength = length
        lockPath = lock.path
      }
    }
    for (const unlock of unlocks) {
      if (!isSameOrInside(unlock, rel)) continue
      const length = pathKey(unlock).length
      if (length > bestLength) {
        bestLength = length
        lockPath = null
      }
    }
    return { locked: lockPath !== null, lockPath }
  }

  private ancestorState(rel: string): { locked: boolean; lockPath: string | null } {
    const slash = rel.lastIndexOf('/')
    if (slash < 0) return { locked: false, lockPath: null }
    return this.effectiveState(rel.slice(0, slash))
  }

  lock(rawPath: string): VaultLock {
    const rel = this.normalize(rawPath)
    if (rel === '.notes' || rel.startsWith('.notes/')) {
      throw new ApiError(400, 'INVALID_PATH', 'cannot lock internal files')
    }
    let target: string
    try {
      target = resolveInRoot(this.config.vault, rel)
    } catch (error) {
      if (error instanceof PathError) {
        throw new ApiError(403, 'PATH_OUTSIDE_VAULT', error.message)
      }
      throw error
    }
    if (!existsSync(target)) {
      throw new ApiError(404, 'NOT_FOUND', `path not found: ${rel}`)
    }
    const state = this.load()
    const key = pathKey(rel)
    const existing = state.locks.find((lock) => pathKey(lock.path) === key)
    // Locking a path re-locks any descendants that were unlocked individually.
    const unlocks = state.unlocks.filter((unlock) => !isSameOrInside(rel, unlock))
    if (existing && unlocks.length === state.unlocks.length) {
      return { ...existing }
    }
    const next: VaultLock = existing ?? { path: rel, locked_at: new Date().toISOString() }
    this.save({
      locks: existing ? state.locks : [...state.locks, next],
      unlocks,
    })
    return { ...next }
  }

  /**
   * Unlock exactly this path. Under a locked parent this stores an unlock
   * override so siblings stay locked; otherwise the lock record is removed.
   */
  unlock(rawPath: string): boolean {
    const rel = this.normalize(rawPath)
    const state = this.load()
    const key = pathKey(rel)
    const parent = this.ancestorState(rel)
    const hadLock = state.locks.some((lock) => pathKey(lock.path) === key)
    const hadUnlock = state.unlocks.some((unlock) => pathKey(unlock) === key)
    if (!hadLock && !hadUnlock && !this.effectiveState(rel).locked) return false

    const locks = state.locks.filter((lock) => pathKey(lock.path) !== key)
    if (parent.locked) {
      if (hadLock || !hadUnlock) {
        this.save({
          locks,
          unlocks: [...state.unlocks.filter((unlock) => pathKey(unlock) !== key), rel],
        })
        return true
      }
      return false
    }
    if (!hadLock && !hadUnlock) return false
    this.save({
      locks,
      unlocks: state.unlocks.filter((unlock) => pathKey(unlock) !== key),
    })
    return true
  }

  isDirectlyLocked(rel: string): boolean {
    const key = pathKey(rel)
    return this.load().locks.some((lock) => pathKey(lock.path) === key)
  }

  /** The lock path that protects `rel`, or null when writable. */
  coveringLock(rel: string): VaultLock | null {
    const state = this.effectiveState(rel)
    if (!state.locked || !state.lockPath) return null
    const key = pathKey(state.lockPath)
    const lock = this.load().locks.find((item) => pathKey(item.path) === key)
    return lock ? { ...lock } : null
  }

  isLocked(rel: string): boolean {
    return this.effectiveState(rel).locked
  }

  /** A lock on the path itself or any descendant under it. */
  treeCoveringLock(rel: string): VaultLock | null {
    const { locks } = this.load()
    for (const lock of locks) {
      if (isSameOrInside(rel, lock.path)) return { ...lock }
    }
    return null
  }

  /** Reject writes to a locked path or to any path inside a locked folder. */
  assertWritable(rel: string, action = '修改'): void {
    const lock = this.coveringLock(rel)
    if (!lock) return
    throw new ApiError(
      423,
      'LOCKED',
      lock.path === rel
        ? `“${rel}”已锁定，无法${action}`
        : `所在文件夹“${lock.path}”已锁定，无法${action}“${rel}”`,
    )
  }

  /** Reject moving/deleting a tree that contains a locked path. */
  assertTreeWritable(rel: string, action = '修改'): void {
    this.assertWritable(rel, action)
    const lock = this.treeCoveringLock(rel)
    if (!lock) return
    const key = pathKey(rel)
    if (pathKey(lock.path) === key) {
      throw new ApiError(423, 'LOCKED', `“${rel}”已锁定，无法${action}`)
    }
    throw new ApiError(
      423,
      'LOCKED',
      `“${rel}”包含已锁定的“${lock.path}”，无法${action}`,
    )
  }
}
