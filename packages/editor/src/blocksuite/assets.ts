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

export async function prepareImageAssets(
  markdown: string,
  notePath: string,
  blob: BlobCRUD,
  assetUrlBuilder?: (path: string) => string,
): Promise<ImageAssets> {
  const manager = await createAssetsManager(blob)
  const restore = new Map<string, ImageRestore>()

  for (const ref of imageRefs(markdown)) {
    const source = ref.src
    if (!source || isRemote(source)) continue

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
        const response = await fetch(assetUrl)
        if (!response.ok) continue

        const raw = await response.blob()
        const fileName = vaultPath.split('/').pop() ?? 'image'
        const file = new File([raw], fileName, {
          type: raw.type || 'application/octet-stream',
        })
        const blobId = await sha256Hex(await raw.arrayBuffer())

        manager.getAssets().set(blobId, file)
        await manager.writeToBlob(blobId)
        for (const candidate of candidates) {
          manager.getPathBlobIdMap().set(candidate, blobId)
        }
        manager.getPathBlobIdMap().set(source.replace(/^\.\//, ''), blobId)
        manager.getPathBlobIdMap().set(fileName, blobId)
        restore.set(fileName, { src: source, alt: ref.alt, title: ref.title })
        break
      } catch {
        // Try the next candidate; the note stays usable if all fail.
      }
    }
  }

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
