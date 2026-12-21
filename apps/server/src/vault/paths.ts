import { existsSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

export const MARKDOWN_SUFFIXES = new Set(['.md', '.markdown'])
const DRIVE_RE = /^[A-Za-z]:/

export class PathError extends Error {}

/** Normalize a vault-relative path to POSIX form, rejecting escapes. */
export function normalizeRelPath(raw: string, options: { allowEmpty?: boolean } = {}): string {
  if (typeof raw !== 'string') throw new PathError('path must be a string')
  if (raw.includes('\u0000')) throw new PathError('path contains a NUL byte')

  const text = raw.trim().normalize('NFC').replace(/\\/g, '/')
  if (text.startsWith('/') || DRIVE_RE.test(text)) {
    throw new PathError(`absolute paths are not allowed: ${JSON.stringify(raw)}`)
  }

  const parts: string[] = []
  for (const part of text.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      throw new PathError(`path traversal is not allowed: ${JSON.stringify(raw)}`)
    }
    parts.push(part)
  }
  if (parts.length === 0 && !options.allowEmpty) throw new PathError('path is empty')
  return parts.join('/')
}

export function isInside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/** Resolve symlinks for the longest existing prefix so non-existent targets are safe too. */
export function realpathAllowMissing(target: string): string {
  let current = target
  const tail: string[] = []
  while (!existsSync(current)) {
    const parent = resolve(current, '..')
    if (parent === current) break
    tail.unshift(current.slice(parent.length).replace(/^[\\/]+/, ''))
    current = parent
  }
  let base: string
  try {
    base = realpathSync(current)
  } catch {
    base = resolve(current)
  }
  return tail.length ? join(base, ...tail) : base
}

/** Resolve `relative` inside `root`, rejecting absolute paths, `..`, and symlink escapes. */
export function resolveInRoot(
  root: string,
  relativePath: string,
  options: { allowEmpty?: boolean } = {},
): string {
  const rel = normalizeRelPath(relativePath, options)
  let rootResolved: string
  try {
    rootResolved = realpathSync(root)
  } catch {
    throw new PathError(`root does not exist: ${root}`)
  }
  const target = resolve(rootResolved, rel)
  if (!isInside(rootResolved, target)) {
    throw new PathError(`path escapes root: ${JSON.stringify(relativePath)}`)
  }
  const real = realpathAllowMissing(target)
  if (!isInside(rootResolved, real)) {
    throw new PathError(`path escapes root: ${JSON.stringify(relativePath)}`)
  }
  return real
}

export function ensureMarkdownPath(relativePath: string): string {
  const rel = normalizeRelPath(relativePath)
  const lower = rel.toLowerCase()
  if (!lower.endsWith('.md') && !lower.endsWith('.markdown')) {
    throw new PathError(`not a markdown file: ${JSON.stringify(relativePath)}`)
  }
  return rel
}

export function isMarkdownName(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.endsWith('.md') || lower.endsWith('.markdown')
}

export function isFlowName(name: string): boolean {
  return name.toLowerCase().endsWith('.flow.json')
}

/** Convert an arbitrary user-supplied absolute path to a canonical directory path. */
export function canonicalAbsolutePath(raw: string): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new PathError('path is empty')
  if (raw.includes('\u0000')) throw new PathError('path contains a NUL byte')
  const text = raw.trim().replace(/\//g, sep)
  if (!isAbsolute(text)) throw new PathError('path must be absolute')
  let resolved = resolve(text)
  if (existsSync(resolved)) {
    try {
      resolved = realpathSync(resolved)
    } catch {
      // Keep the resolved path when realpath fails.
    }
  }
  return resolved
}

export function isDirectoryPath(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** Pick the requested path, or the first free `name (2)`, `name (3)` sibling. */
export function nextAvailableSiblingName(
  rel: string,
  exists: (candidate: string) => boolean,
): string {
  if (!exists(rel)) return rel
  const slash = rel.lastIndexOf('/')
  const prefix = slash >= 0 ? rel.slice(0, slash + 1) : ''
  const base = slash >= 0 ? rel.slice(slash + 1) : rel
  for (let index = 2; index <= 9999; index += 1) {
    const candidate = `${prefix}${base} (${index})`
    if (!exists(candidate)) return candidate
  }
  throw new PathError(`no available name for: ${rel}`)
}
