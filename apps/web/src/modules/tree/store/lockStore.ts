import { api } from '@local-notes/shared'
import { create } from 'zustand'

interface VaultLockItem {
  path: string
  locked_at?: string
}

type LockStateValue = 'locked' | 'unlocked' | null

function isSameOrInside(parent: string, path: string): boolean {
  return path === parent || path.startsWith(`${parent}/`)
}

function effectiveRecordState(
  locks: string[],
  unlocks: string[],
  path: string,
): LockStateValue {
  let bestLength = -1
  let state: LockStateValue = null
  for (const lock of locks) {
    if (!isSameOrInside(lock, path)) continue
    if (lock.length > bestLength) {
      bestLength = lock.length
      state = 'locked'
    }
  }
  for (const unlock of unlocks) {
    if (!isSameOrInside(unlock, path)) continue
    if (unlock.length > bestLength) {
      bestLength = unlock.length
      state = 'unlocked'
    }
  }
  return state
}

/** True when `path` is protected by a lock on itself or an ancestor, unless an unlock override applies. */
export function isPathLockedBy(
  locks: string[],
  unlocks: string[],
  path: string,
): boolean {
  return effectiveRecordState(locks, unlocks, path) === 'locked'
}

/** True only when the exact path has its own independent lock record. */
export function hasDirectLockIn(paths: string[], path: string): boolean {
  return paths.includes(path)
}

interface LocksState {
  paths: string[]
  unlocks: string[]
  loaded: boolean
  loading: boolean
  load: (force?: boolean) => Promise<void>
  lock: (path: string) => Promise<void>
  unlock: (path: string) => Promise<void>
}

let inflight: Promise<void> | null = null
let loadSeq = 0

export const useLocksStore = create<LocksState>((set, get) => ({
  paths: [],
  unlocks: [],
  loaded: false,
  loading: false,

  load: (force = false) => {
    if (!force && (get().loaded || inflight)) return inflight ?? Promise.resolve()
    const seq = ++loadSeq
    set({ loading: true })
    const request = api
      .get<{ items?: VaultLockItem[]; unlocks?: string[] }>('/locks', {
        cache: 'no-store',
      })
      .then((data) => {
        if (seq !== loadSeq) return
        const paths = (data.items ?? [])
          .map((item) => item.path)
          .filter((path): path is string => typeof path === 'string' && path.length > 0)
        const unlocks = (data.unlocks ?? []).filter(
          (path): path is string => typeof path === 'string' && path.length > 0,
        )
        set({ paths, unlocks, loaded: true })
      })
      .catch(() => {
        if (seq === loadSeq) set({ loaded: true })
      })
      .finally(() => {
        if (seq !== loadSeq) return
        set({ loading: false })
        if (inflight === request) inflight = null
      })
    inflight = request
    return request
  },

  lock: async (path: string) => {
    await api.post('/locks', { path })
    await get().load(true)
  },

  unlock: async (path: string) => {
    await api.del(`/locks?path=${encodeURIComponent(path)}`)
    await get().load(true)
  },
}))
