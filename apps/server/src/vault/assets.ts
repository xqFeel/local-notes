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

export function assetUsedElsewhere(root: string, assetPath: string): boolean {
  const name = assetPath.split(/[\\/]/).pop() ?? ''
  const ignored = new Set(['.notes', 'node_modules', '.git', 'assets'])
  const walk = (directory: string): boolean => {
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return false
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = join(directory, entry.name)
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) continue
        if (walk(full)) return true
      } else if (entry.isFile() && isMarkdownName(entry.name)) {
        try {
          if (readFileSync(full, 'utf8').includes(name)) return true
        } catch {
          // Ignore unreadable files.
        }
      }
    }
    return false
  }
  return walk(resolve(root))
}

export function cleanupNoteAssets(root: string, notePath: string, content: string): void {
  const rootReal = realExisting(root) ?? resolve(root)
  for (const asset of referencedAssets(notePath, content, rootReal)) {
    if (!existsSync(asset) || assetUsedElsewhere(rootReal, asset)) continue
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
