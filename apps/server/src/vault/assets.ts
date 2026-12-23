import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { isInside, isMarkdownName } from './paths'

const LINK_RE = /!?\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))\)/g

function safeUnquote(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function realExisting(path: string): string | null {
  try {
    return realpathSync(path)
  } catch {
    return null
  }
}

/**
 * Resolve local non-Markdown links in a note to files that really live inside
 * the note's sibling `assets` directory (which itself must stay inside `root`).
 */
export function referencedAssets(notePath: string, content: string, root?: string): string[] {
  const noteDir = realExisting(dirname(notePath)) ?? resolve(dirname(notePath))
  const assetsDir = join(noteDir, 'assets')
  const assetsReal = realExisting(assetsDir)
  if (!assetsReal) return []
  if (root) {
    const rootReal = realExisting(root) ?? resolve(root)
    if (!isInside(rootReal, assetsReal)) return []
  }

  const found: string[] = []
  LINK_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = LINK_RE.exec(content)) !== null) {
    let raw = (match[1] || match[2] || '').trim()
    raw = raw.split('#', 1)[0]
    if (!raw || /^(?:https?:\/\/|mailto:|data:)/i.test(raw)) continue
    if (/\.(?:md|markdown)$/i.test(raw)) continue
    const target = isAbsolute(raw)
      ? resolve(safeUnquote(raw))
      : resolve(noteDir, safeUnquote(raw))
    const targetReal = realExisting(target)
    if (!targetReal) continue
    try {
      if (!statSync(targetReal).isFile()) continue
    } catch {
      continue
    }
    if (!isInside(assetsReal, targetReal)) continue
    found.push(targetReal)
  }
  return found
}

/** Read every Markdown file once and return which of the given asset names are still referenced. */
function collectUsedAssetNames(root: string, names: Set<string>): Set<string> {
  const used = new Set<string>()
  if (names.size === 0) return used
  const ignored = new Set(['.notes', 'node_modules', '.git', 'assets'])
  const walk = (directory: string): void => {
    if (used.size === names.size) return
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = join(directory, entry.name)
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) continue
        walk(full)
        if (used.size === names.size) return
      } else if (entry.isFile() && isMarkdownName(entry.name)) {
        let text: string
        try {
          text = readFileSync(full, 'utf8')
        } catch {
          continue
        }
        for (const name of names) {
          if (!used.has(name) && text.includes(name)) {
            used.add(name)
            if (used.size === names.size) return
          }
        }
      }
    }
  }
  walk(resolve(root))
  return used
}

export function assetUsedElsewhere(root: string, assetPath: string): boolean {
  const name = assetPath.split(/[\\/]/).pop() ?? ''
  return collectUsedAssetNames(root, new Set([name])).has(name)
}

export function cleanupNoteAssets(root: string, notePath: string, content: string): void {
  const rootReal = realExisting(root) ?? resolve(root)
  const assets = referencedAssets(notePath, content, rootReal).filter((asset) =>
    existsSync(asset),
  )
  const names = new Set(assets.map((asset) => asset.split(/[\\/]/).pop() ?? ''))
  const used = collectUsedAssetNames(rootReal, names)
  for (const asset of assets) {
    if (used.has(asset.split(/[\\/]/).pop() ?? '')) continue
    try {
      const check = realExisting(asset)
      if (!check || !isInside(rootReal, check)) continue
      unlinkSync(check)
    } catch {
      // Ignore cleanup failures.
    }
  }
  const assetsDir = join(dirname(notePath), 'assets')
  if (existsSync(assetsDir)) {
    try {
      const assetsReal = realExisting(assetsDir)
      if (assetsReal && isInside(rootReal, assetsReal) && readdirSync(assetsReal).length === 0) {
        rmdirSync(assetsReal)
      }
    } catch {
      // Ignore non-empty or missing directories.
    }
  }
}
