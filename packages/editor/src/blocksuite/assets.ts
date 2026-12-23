import type { AssetsManager, BlobCRUD } from '@blocksuite/store'

import { isRemote, resolveVaultRelative, vaultRootRelative } from '@local-notes/shared'

import { mapOutsideCode } from './markdown-utils'

const IMAGE_RE = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g
const EXPORT_IMAGE_RE = /!\[([^\]]*)\]\(assets\/([^)\s]+)(?:\s+"[^"]*")?\)/g

export interface ImageRestore {
  src: string
  alt: string
  title?: string
}

export interface ImageAssets {
  manager: AssetsManager
  restore: Map<string, ImageRestore>
}

export async function createAssetsManager(blob: BlobCRUD): Promise<AssetsManager> {
  const { AssetsManager } = await import('@blocksuite/store')
  return new AssetsManager({ blob })
}

function imageRefs(markdown: string): Array<{
  alt: string
  src: string
  title?: string
}> {
  const refs: Array<{ alt: string; src: string; title?: string }> = []
  mapOutsideCode(markdown, (text) => {
    for (const match of text.matchAll(IMAGE_RE)) {
      refs.push({ alt: match[1], src: match[2], title: match[3] })
    }
    return text
  })
  return refs
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

interface CachedImageAsset {
  file: File
  blobId: string
  at: number
  bytes: number
}

const ASSET_CACHE_TTL_MS = 60_000
const ASSET_CACHE_MAX = 64
const ASSET_CACHE_MAX_BYTES = 32 * 1024 * 1024
const ASSET_SWEEP_INTERVAL_MS = 60_000
const assetCache = new Map<string, CachedImageAsset>()
const assetInflight = new Map<string, Promise<CachedImageAsset>>()
let assetCacheBytes = 0
let assetSweepTimer: number | undefined

function deleteCachedAsset(url: string): void {
  const cached = assetCache.get(url)
  if (!cached) return
  assetCacheBytes -= cached.bytes
  assetCache.delete(url)
}

function sweepExpiredAssets(now = Date.now()): void {
  for (const [url, cached] of assetCache) {
    if (now - cached.at > ASSET_CACHE_TTL_MS) deleteCachedAsset(url)
  }
}

function ensureAssetSweeper(): void {
  if (typeof window === 'undefined' || assetSweepTimer !== undefined) return
  assetSweepTimer = window.setInterval(() => sweepExpiredAssets(), ASSET_SWEEP_INTERVAL_MS)
}

function readCachedAsset(url: string): CachedImageAsset | null {
  const cached = assetCache.get(url)
  if (!cached) return null
  if (Date.now() - cached.at > ASSET_CACHE_TTL_MS) {
    deleteCachedAsset(url)
    return null
  }
  assetCache.delete(url)
  assetCache.set(url, cached)
  return cached
}

function writeCachedAsset(url: string, asset: CachedImageAsset): void {
  deleteCachedAsset(url)
  if (asset.bytes > ASSET_CACHE_MAX_BYTES) return
  ensureAssetSweeper()
  sweepExpiredAssets()
  assetCache.set(url, asset)
  assetCacheBytes += asset.bytes
  while (assetCache.size > ASSET_CACHE_MAX || assetCacheBytes > ASSET_CACHE_MAX_BYTES) {
    const oldest = assetCache.keys().next().value
    if (oldest === undefined) break
    deleteCachedAsset(oldest)
  }
}

async function loadImageAsset(url: string, fileName: string): Promise<CachedImageAsset> {
  const cached = readCachedAsset(url)
  if (cached) return cached
  const inflight = assetInflight.get(url)
  if (inflight) return inflight
  const task = (async () => {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`image request failed: ${response.status}`)
    const raw = await response.blob()
    const file = new File([raw], fileName, {
      type: raw.type || 'application/octet-stream',
    })
    const blobId = await sha256Hex(await raw.arrayBuffer())
    const entry: CachedImageAsset = {
      file,
      blobId,
      at: Date.now(),
      bytes: file.size,
    }
    writeCachedAsset(url, entry)
    return entry
  })()
  assetInflight.set(url, task)
  try {
    return await task
  } finally {
    assetInflight.delete(url)
  }
}

interface ResolvedImage {
  ref: ReturnType<typeof imageRefs>[number]
  vaultPath: string
  candidates: string[]
  asset: CachedImageAsset
}

export async function prepareImageAssets(
  markdown: string,
  notePath: string,
  blob: BlobCRUD,
  assetUrlBuilder?: (path: string) => string,
): Promise<ImageAssets> {
  const manager = await createAssetsManager(blob)
  const restore = new Map<string, ImageRestore>()
  const refs = markdown.includes('![') ? imageRefs(markdown) : []

  const resolved = await Promise.all(
    refs.map(async (ref): Promise<ResolvedImage | null> => {
      const source = ref.src
      if (!source || isRemote(source)) return null
      const candidates = Array.from(
        new Set(
          [
            resolveVaultRelative(source, notePath),
            vaultRootRelative(source),
          ].filter(Boolean),
        ),
      )
      for (const vaultPath of candidates) {
        try {
          const assetUrl = assetUrlBuilder
            ? assetUrlBuilder(vaultPath)
            : `/api/assets?path=${encodeURIComponent(vaultPath)}`
          const fileName = vaultPath.split('/').pop() ?? 'image'
          const asset = await loadImageAsset(assetUrl, fileName)
          return { ref, vaultPath, candidates, asset }
        } catch {
          // Try the next candidate; the note stays usable if all fail.
        }
      }
      return null
    }),
  )

  const blobs = new Map<string, File>()
  for (const item of resolved) {
    if (!item) continue
    const { ref, candidates, asset } = item
    const fileName = item.vaultPath.split('/').pop() ?? 'image'
    manager.getAssets().set(asset.blobId, asset.file)
    blobs.set(asset.blobId, asset.file)
    for (const candidate of candidates) {
      manager.getPathBlobIdMap().set(candidate, asset.blobId)
    }
    manager.getPathBlobIdMap().set(ref.src.replace(/^\.\//, ''), asset.blobId)
    manager.getPathBlobIdMap().set(fileName, asset.blobId)
    restore.set(fileName, { src: ref.src, alt: ref.alt, title: ref.title })
  }

  await Promise.all([...blobs.keys()].map((blobId) => manager.writeToBlob(blobId)))
  return { manager, restore }
}

export function restoreImagePaths(
  markdown: string,
  restore: Map<string, ImageRestore>,
): string {
  if (restore.size === 0) return markdown

  return mapOutsideCode(markdown, (text) =>
    text.replace(
      EXPORT_IMAGE_RE,
      (match, _alt: string, fileName: string) => {
        const original = restore.get(fileName)
        if (!original) return match
        const title = original.title ? ` "${original.title}"` : ''
        return `![${original.alt}](${original.src}${title})`
      },
    ),
  )
}
