export const TREE_CACHE_TTL_MS = 2_000
const TREE_CACHE_MAX = 16

interface TreeCacheRecord {
  at: number
  value: Record<string, unknown>
}

const cache = new Map<string, TreeCacheRecord>()

export function getCachedTree(key: string): Record<string, unknown> | null {
  const entry = cache.get(key)
  if (!entry) return null
  if (Date.now() - entry.at > TREE_CACHE_TTL_MS) {
    cache.delete(key)
    return null
  }
  cache.delete(key)
  cache.set(key, entry)
  return entry.value
}

export function setCachedTree(key: string, value: Record<string, unknown>): void {
  cache.set(key, { at: Date.now(), value })
  while (cache.size > TREE_CACHE_MAX) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

/** Drop every cached tree after a filesystem mutation or watcher batch. */
export function invalidateTreeCache(): void {
  cache.clear()
}
