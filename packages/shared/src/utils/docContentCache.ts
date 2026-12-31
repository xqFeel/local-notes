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

export interface DocContentCacheConfig {
  maxAgeMs: number
  maxEntries: number
}

export const DOC_CONTENT_CACHE_DEFAULTS: DocContentCacheConfig = {
  maxAgeMs: 15_000,
  maxEntries: 24,
}

export const DOC_CONTENT_CACHE_LIMITS = {
  maxAgeMs: { min: 5_000, max: 300_000, step: 5_000 },
  maxEntries: { min: 8, max: 120, step: 4 },
} as const

export interface DocContentCacheStats {
  entries: number
  totalBytes: number
  maxAgeMs: number
  maxEntries: number
  maxTotalBytes: number
}

const MIN_TOTAL_BYTES = 4 * 1024 * 1024
const MAX_TOTAL_BYTES = 40 * 1024 * 1024
const BYTES_PER_ENTRY = Math.floor((8 * 1024 * 1024) / 24)
const MAX_ENTRY_BYTES = 2 * 1024 * 1024
const MAX_GENERATION_KEYS = 256

const contentCache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<CachedDocContent>>()
const keyGenerations = new Map<string, number>()
let globalGeneration = 0
let totalBytes = 0
let sweepTimer: number | undefined
let sweepIntervalMs = 0

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, number))
}

function normalizeCacheConfig(
  patch: Partial<DocContentCacheConfig>,
  base: DocContentCacheConfig,
): DocContentCacheConfig {
  const maxAgeMs = clampNumber(
    patch.maxAgeMs,
    base.maxAgeMs,
    DOC_CONTENT_CACHE_LIMITS.maxAgeMs.min,
    DOC_CONTENT_CACHE_LIMITS.maxAgeMs.max,
  )
  const maxEntries = clampNumber(
    patch.maxEntries,
    base.maxEntries,
    DOC_CONTENT_CACHE_LIMITS.maxEntries.min,
    DOC_CONTENT_CACHE_LIMITS.maxEntries.max,
  )
  return {
    maxAgeMs: Math.round(maxAgeMs / 1000) * 1000,
    maxEntries: Math.round(maxEntries),
  }
}

let cacheConfig: DocContentCacheConfig = { ...DOC_CONTENT_CACHE_DEFAULTS }

/** Total memory budget derived from the configured maximum entry count. */
export function docContentCacheBytesLimit(maxEntries: number): number {
  const normalized = clampNumber(
    maxEntries,
    DOC_CONTENT_CACHE_DEFAULTS.maxEntries,
    DOC_CONTENT_CACHE_LIMITS.maxEntries.min,
    DOC_CONTENT_CACHE_LIMITS.maxEntries.max,
  )
  return Math.min(MAX_TOTAL_BYTES, Math.max(MIN_TOTAL_BYTES, normalized * BYTES_PER_ENTRY))
}

export function getDocContentCacheConfig(): DocContentCacheConfig {
  return { ...cacheConfig }
}

export function getDocContentCacheStats(): DocContentCacheStats {
  return {
    entries: contentCache.size,
    totalBytes,
    maxAgeMs: cacheConfig.maxAgeMs,
    maxEntries: cacheConfig.maxEntries,
    maxTotalBytes: docContentCacheBytesLimit(cacheConfig.maxEntries),
  }
}

/** Update runtime cache limits and trim entries that exceed the new budget. */
export function configureDocContentCache(
  patch: Partial<DocContentCacheConfig>,
): DocContentCacheConfig {
  cacheConfig = normalizeCacheConfig(patch, cacheConfig)
  const limit = docContentCacheBytesLimit(cacheConfig.maxEntries)
  sweepExpired()
  while (contentCache.size > cacheConfig.maxEntries || totalBytes > limit) {
    const oldest = contentCache.keys().next().value
    if (oldest === undefined) break
    deleteEntry(oldest)
  }
  if (sweepTimer !== undefined && typeof window !== 'undefined') {
    const nextInterval = Math.max(5_000, Math.min(30_000, cacheConfig.maxAgeMs))
    if (nextInterval !== sweepIntervalMs) {
      window.clearInterval(sweepTimer)
      sweepTimer = undefined
    }
  }
  ensureSweeper()
  return { ...cacheConfig }
}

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
    if (now - entry.at > cacheConfig.maxAgeMs) deleteEntry(key)
  }
}

function ensureSweeper(): void {
  if (typeof window === 'undefined' || sweepTimer !== undefined) return
  sweepIntervalMs = Math.max(5_000, Math.min(30_000, cacheConfig.maxAgeMs))
  sweepTimer = window.setInterval(() => sweepExpired(), sweepIntervalMs)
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
  maxAgeMs = cacheConfig.maxAgeMs,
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
  const totalLimit = docContentCacheBytesLimit(cacheConfig.maxEntries)
  while (contentCache.size > cacheConfig.maxEntries || totalBytes > totalLimit) {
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
