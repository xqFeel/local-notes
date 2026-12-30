import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import type { AppConfig } from '../config'
import { ApiError } from '../errors'
import { referencedAssets } from './assets'
import { isFlowName, isMarkdownName, normalizeRelPath, PathError, resolveInRoot } from './paths'
import { readText } from './writer'
import { createZip, type ZipEntryInput } from './zip'

export interface VaultExport {
  filename: string
  contentType: string
  data: Buffer
}

function markdownStem(name: string): string {
  return name.replace(/\.(?:md|markdown)$/i, '') || 'note'
}

function toPosix(path: string): string {
  return path.split(sep).join('/')
}

function collectFolderEntries(
  directory: string,
  namePrefix: string,
  ignored: Set<string>,
  out: ZipEntryInput[],
): void {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return
  }
  entries.sort((left, right) =>
    left.name.toLowerCase() < right.name.toLowerCase() ? -1 : left.name.toLowerCase() > right.name.toLowerCase() ? 1 : 0,
  )
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const full = join(directory, entry.name)
    if (entry.isDirectory()) {
      if (ignored.has(entry.name)) continue
      collectFolderEntries(full, `${namePrefix}/${entry.name}`, ignored, out)
    } else if (entry.isFile()) {
      out.push({
        name: `${namePrefix}/${entry.name}`,
        data: readFileSync(full),
      })
    }
  }
}

export function exportVaultPath(config: AppConfig, rawPath: string): VaultExport {
  let rel: string
  try {
    rel = normalizeRelPath(rawPath)
  } catch (error) {
    throw new ApiError(
      400,
      'INVALID_PATH',
      error instanceof Error ? error.message : String(error),
    )
  }
  let target: string
  try {
    target = resolveInRoot(config.vault, rel)
  } catch (error) {
    if (error instanceof PathError) {
      throw new ApiError(403, 'PATH_OUTSIDE_VAULT', error.message)
    }
    throw error
  }
  if (!existsSync(target)) {
    throw new ApiError(404, 'NOT_FOUND', `path not found: ${rel}`)
  }
  const stat = statSync(target)
  const name = basename(rel)

  if (stat.isDirectory()) {
    const folderName = name || 'vault'
    const ignored = new Set(['.notes', ...config.ignoreDirs])
    const entries: ZipEntryInput[] = []
    collectFolderEntries(target, folderName, ignored, entries)
    return {
      filename: `${folderName}.zip`,
      contentType: 'application/zip',
      data: createZip(entries),
    }
  }

  if (!stat.isFile()) {
    throw new ApiError(400, 'NOT_EXPORTABLE', `不支持导出该路径：${rel}`)
  }

  if (isMarkdownName(name)) {
    let content: string
    try {
      content = readText(target).text
    } catch {
      throw new ApiError(415, 'UNSUPPORTED_MEDIA', 'file is not valid UTF-8')
    }
    const assets = Array.from(
      new Set(referencedAssets(target, content, config.vault).filter((item) => existsSync(item))),
    )
    if (assets.length === 0) {
      return {
        filename: name,
        contentType: 'text/markdown; charset=utf-8',
        data: Buffer.from(content, 'utf8'),
      }
    }
    const noteDir = dirname(target)
    const entries: ZipEntryInput[] = [
      { name, data: Buffer.from(content, 'utf8') },
      ...assets.map((asset) => ({
        name: toPosix(relative(noteDir, asset)),
        data: readFileSync(asset),
      })),
    ]
    return {
      filename: `${markdownStem(name)}.zip`,
      contentType: 'application/zip',
      data: createZip(entries),
    }
  }

  if (isFlowName(name)) {
    return {
      filename: name,
      contentType: 'application/json; charset=utf-8',
      data: Buffer.from(readText(target).text, 'utf8'),
    }
  }

  throw new ApiError(400, 'NOT_EXPORTABLE', `不支持导出该文件类型：${extname(name) || name}`)
}
