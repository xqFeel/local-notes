import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import type { AppConfig } from '../config'
import { ApiError } from '../errors'
import {
  isFlowName,
  isMarkdownName,
  normalizeRelPath,
  PathError,
  resolveInRoot,
} from './paths'
import { getCachedTree, setCachedTree } from './treeCache'

const ALWAYS_IGNORED = new Set(['.notes', 'assets'])

function baseNode(
  full: string,
  name: string,
  root: string,
  type: 'dir' | 'file',
  children?: Array<Record<string, unknown>>,
): Record<string, unknown> {
  const stat = statSync(full, { bigint: true })
  const node: Record<string, unknown> = {
    name,
    path: relative(root, full).split(sep).join('/'),
    type,
    mtime_ns: Number(stat.mtimeNs),
  }
  if (type === 'dir') {
    node.children = children ?? []
    return node
  }
  node.size = Number(stat.size)
  const markdown = isMarkdownName(name)
  const flow = isFlowName(name)
  node.is_markdown = markdown
  node.fileKind = markdown ? 'markdown' : flow ? 'flow' : 'other'
  return node
}

function scanDir(
  directory: string,
  root: string,
  ignored: Set<string>,
  recurse: boolean,
): Array<Record<string, unknown>> {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return []
  }
  const nodes: Array<Record<string, unknown>> = []
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const full = join(directory, entry.name)
    if (entry.isDirectory()) {
      if (ignored.has(entry.name)) continue
      const children = recurse ? scanDir(full, root, ignored, true) : []
      nodes.push(baseNode(full, entry.name, root, 'dir', children))
    } else if (entry.isFile()) {
      // The tree only exposes Markdown documents and Flow files.
      if (!isMarkdownName(entry.name) && !isFlowName(entry.name)) continue
      nodes.push(baseNode(full, entry.name, root, 'file'))
    }
  }
  nodes.sort((a, b) => {
    const aDir = a.type === 'dir' ? 0 : 1
    const bDir = b.type === 'dir' ? 0 : 1
    if (aDir !== bDir) return aDir - bDir
    const an = String(a.name).toLowerCase()
    const bn = String(b.name).toLowerCase()
    return an < bn ? -1 : an > bn ? 1 : 0
  })
  return nodes
}

export function buildTree(
  config: AppConfig,
  relativePath?: string | null,
): Record<string, unknown> {
  const root = resolve(config.vault)
  const ignored = new Set([...config.ignoreDirs, ...ALWAYS_IGNORED])
  const scopeKey = `${root}\u0000${[...ignored].sort().join(',')}`

  if (relativePath === undefined || relativePath === null) {
    const cacheKey = `${scopeKey}\u0000full`
    const cached = getCachedTree(cacheKey)
    if (cached) return cached
    const result = { root: '', nodes: scanDir(root, root, ignored, true) }
    setCachedTree(cacheKey, result)
    return result
  }

  let rel: string
  try {
    rel = normalizeRelPath(relativePath, { allowEmpty: true })
  } catch (error) {
    throw new ApiError(403, 'PATH_OUTSIDE_VAULT', error instanceof Error ? error.message : String(error))
  }
  let directory: string
  try {
    directory = resolveInRoot(config.vault, rel, { allowEmpty: true })
  } catch (error) {
    if (error instanceof PathError) {
      throw new ApiError(403, 'PATH_OUTSIDE_VAULT', error.message)
    }
    throw error
  }
  if (!existsSync(directory)) {
    throw new ApiError(404, 'NOT_FOUND', 'path not found')
  }
  let stat
  try {
    stat = statSync(directory)
  } catch {
    throw new ApiError(404, 'NOT_FOUND', 'path not found')
  }
  if (!stat.isDirectory()) {
    throw new ApiError(400, 'BAD_REQUEST', 'path is not a directory')
  }
  const cacheKey = `${scopeKey}\u0000dir:${rel}`
  const cached = getCachedTree(cacheKey)
  if (cached) return cached
  const result = { path: rel, nodes: scanDir(directory, root, ignored, false) }
  setCachedTree(cacheKey, result)
  return result
}
