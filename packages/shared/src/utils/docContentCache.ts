export interface CachedDocContent {
  path: string
  content: string
  mtime_ns: number
  size: number
  hash: string
}

interface CacheEntry {
  data: CachedDocContent
  at: number
  bytes: number
}

const DEFAULT_MAX_AGE_MS = 15_000
const MAX_ENTRIES = 24
const MAX_TOTAL_BYTES = 8 * 1024 * 1024
const MAX_ENTRY_BYTES = 2 * 1024 * 1024
const SWEEP_INTERVAL_MS = 30_000
const MAX_GENERATION_KEYS = 256

const contentCache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<CachedDocContent>>()
const keyGenerations = new Map<string, number>()
let globalGeneration = 0
let totalBytes = 0
let sweepTimer: number | undefined

export function docContentCacheKey(path: string, groupId?: string): string {
  return `${groupId ?? '__vault__'}\u0000${path}`
}

function entryBytes(data: CachedDocContent): number {
  return (data.content.length + data.path.length + data.hash.length) * 2 + 64
}

function deleteEntry(key: string): void {
  const entry = contentCache.get(key)
  if (!entry) return
  totalBytes -= entry.bytes
  contentCache.delete(key)
}

function sweepExpired(now = Date.now()): void {
  for (const [key, entry] of contentCache) {
    if (now - entry.at > DEFAULT_MAX_AGE_MS) deleteEntry(key)
  }
}

function ensureSweeper(): void {
  if (typeof window === 'undefined' || sweepTimer !== undefined) return
  sweepTimer = window.setInterval(() => sweepExpired(), SWEEP_INTERVAL_MS)
}

function keyGeneration(key: string): number {
  return keyGenerations.get(key) ?? 0
}

function bumpKeyGeneration(key: string): void {
  const next = (keyGenerations.get(key) ?? 0) + 1
  keyGenerations.delete(key)
  keyGenerations.set(key, next)
  while (keyGenerations.size > MAX_GENERATION_KEYS) {
    const oldest = keyGenerations.keys().next().value
    if (oldest === undefined) break
    keyGenerations.delete(oldest)
  }
}

export function peekCachedDocContent(
  path: string,
  groupId?: string,
  maxAgeMs = DEFAULT_MAX_AGE_MS,
): CachedDocContent | null {
  const key = docContentCacheKey(path, groupId)
  const entry = contentCache.get(key)
  if (!entry) return null
  if (Date.now() - entry.at > maxAgeMs) {
    deleteEntry(key)
    return null
  }
  contentCache.delete(key)
  contentCache.set(key, entry)
  return entry.data
}

export function setCachedDocContent(
  path: string,
  groupId: string | undefined,
  data: CachedDocContent,
): void {
  const key = docContentCacheKey(path, groupId)
  // Advance the key generation so an older in-flight load cannot overwrite
  // this fresher value (for example a save result).
  bumpKeyGeneration(key)
  deleteEntry(key)
  const bytes = entryBytes(data)
  if (bytes > MAX_ENTRY_BYTES) return
  ensureSweeper()
  sweepExpired()
  contentCache.set(key, { data, at: Date.now(), bytes })
  totalBytes += bytes
  while (contentCache.size > MAX_ENTRIES || totalBytes > MAX_TOTAL_BYTES) {
    const oldest = contentCache.keys().next().value
    if (oldest === undefined) break
    deleteEntry(oldest)
  }
}

export function invalidateCachedDocContent(path?: string, groupId?: string): void {
  if (path === undefined) {
    contentCache.clear()
    inflight.clear()
    totalBytes = 0
    globalGeneration += 1
    return
  }
  const key = docContentCacheKey(path, groupId)
  deleteEntry(key)
  inflight.delete(key)
  bumpKeyGeneration(key)
}

export function loadCachedDocContent(
  path: string,
  groupId: string | undefined,
  loader: () => Promise<CachedDocContent>,
  options: { maxAgeMs?: number; force?: boolean } = {},
): Promise<CachedDocContent> {
  const key = docContentCacheKey(path, groupId)
  if (!options.force) {
    const hit = peekCachedDocContent(path, groupId, options.maxAgeMs)
    if (hit) return Promise.resolve(hit)
    const pending = inflight.get(key)
    if (pending) return pending
  } else {
    deleteEntry(key)
    inflight.delete(key)
    bumpKeyGeneration(key)
  }
  const generationAtStart = globalGeneration
  const keyGenAtStart = keyGeneration(key)
  const task = (async () => {
    const data = await loader()
    if (
      globalGeneration === generationAtStart &&
      keyGeneration(key) === keyGenAtStart
    ) {
      setCachedDocContent(path, groupId, data)
    }
    return data
  })()
  inflight.set(key, task)
  const clearInflight = () => {
    if (inflight.get(key) === task) inflight.delete(key)
  }
  task.then(clearInflight, clearInflight)
  return task
}
