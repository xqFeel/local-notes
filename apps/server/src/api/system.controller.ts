import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import {
  loadPreferences,
  savePreferences,
  type Preferences,
} from '../config'
import { ctx } from '../context'
import { ApiError } from '../errors'
import { all, connect } from '../index/db'
import { ensureSchema } from '../index/schema'
import {
  canonicalAbsolutePath,
  isMarkdownName,
  normalizeRelPath,
  resolveInRoot,
} from '../vault/paths'
import { bodyRecord, errorMessage, stringParam } from './helpers'

const VERSION = '0.4.0'

const BUILTIN_THEMES = [
  { id: 'light', name: '浅色', builtin: true },
  { id: 'dark', name: '深色', builtin: true },
  { id: 'light-yellow', name: '浅黄', builtin: true },
  { id: 'light-green', name: '浅绿', builtin: true },
  { id: 'light-pink', name: '浅粉', builtin: true },
  { id: 'light-purple', name: '浅紫', builtin: true },
  { id: 'light-blue', name: '浅蓝', builtin: true },
  { id: 'light-red', name: '浅红', builtin: true },
]
const BUILTIN_IDS = new Set(BUILTIN_THEMES.map((item) => item.id))
const THEME_ID_RE = /^[a-z0-9_-]+$/
const THEME_NAME_RE = /\/\*\s*@name:\s*(.+?)\s*\*\//
const TOKEN_NAME_RE = /^--[a-z0-9-]+$/

function sanitizeThemeCss(themeId: string, text: string): string {
  if (text.includes('@import') || text.includes('url(')) return ''
  const escaped = themeId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(
    `\\[data-theme\\s*=\\s*['"]?${escaped}['"]?\\]\\s*\\{([^}]*)\\}`,
    's',
  )
  const match = pattern.exec(text)
  if (!match) return ''
  const declarations: string[] = []
  for (const part of match[1].split(';')) {
    const colon = part.indexOf(':')
    if (colon < 0) continue
    const name = part.slice(0, colon).trim()
    const value = part.slice(colon + 1).trim()
    if (/[{};<>]/.test(value)) continue
    if (name === 'color-scheme') {
      if (!['light', 'dark', 'normal', 'light dark'].includes(value)) continue
    } else if (!TOKEN_NAME_RE.test(name)) {
      continue
    }
    declarations.push(`  ${name}: ${value};`)
  }
  if (declarations.length === 0) return ''
  return `[data-theme="${themeId}"] {\n${declarations.join('\n')}\n}\n`
}

function themeFiles(): string[] {
  const dir = ctx().config.themesPath
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.css'))
    .map((name) => name.slice(0, -4))
    .filter((id) => THEME_ID_RE.test(id))
    .sort()
    .map((id) => join(dir, `${id}.css`))
}

function themeName(path: string): string {
  const stem = path.split(/[\\/]/).pop()!.replace(/\.css$/, '')
  try {
    const text = readFileSync(path, 'utf8')
    const match = THEME_NAME_RE.exec(text)
    return match ? match[1] : stem
  } catch {
    return stem
  }
}

const INSPECT_MAX_FILES = 5000
const INSPECT_IGNORED_DIRS = new Set(['.notes', 'assets'])

function inspectWorkspaceFolder(root: string, ignoreDirs: Set<string>) {
  const ignored = new Set([...ignoreDirs, ...INSPECT_IGNORED_DIRS])
  let markdown = 0
  let flows = 0
  let otherFiles = 0
  let folders = 0
  let truncated = false
  const extCounts = new Map<string, number>()
  const samples: string[] = []

  const walk = (directory: string, relativeDir: string): void => {
    if (truncated) return
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) continue
        folders += 1
        walk(join(directory, entry.name), relativePath)
        if (truncated) return
      } else if (entry.isFile()) {
        if (markdown + flows + otherFiles >= INSPECT_MAX_FILES) {
          truncated = true
          return
        }
        if (isMarkdownName(entry.name)) {
          markdown += 1
        } else if (entry.name.toLowerCase().endsWith('.flow.json')) {
          flows += 1
        } else {
          otherFiles += 1
          const ext = extname(entry.name).toLowerCase() || '(无扩展名)'
          extCounts.set(ext, (extCounts.get(ext) ?? 0) + 1)
          if (samples.length < 5) samples.push(relativePath)
        }
      }
    }
  }

  walk(root, '')
  const totalFiles = markdown + flows + otherFiles
  return {
    path: root,
    markdown,
    flows,
    otherFiles,
    folders,
    empty: totalFiles === 0 && folders === 0,
    otherExtensions: [...extCounts.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 6)
      .map(([ext, count]) => ({ ext, count })),
    samples,
    truncated,
  }
}

@Controller('api')
export class SystemController {
  @Get('health')
  health() {
    return {
      status: 'ok',
      version: VERSION,
      index_state: 'idle',
    }
  }

  @Get('settings')
  readSettings() {
    const config = ctx().config
    const data = loadPreferences(config)
    data.vault_path = config.vault
    return data
  }

  @Put('settings')
  updateSettings(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    const config = ctx().config
    const data: Preferences = loadPreferences(config)

    if (typeof body.theme === 'string') data.theme = body.theme
    if (typeof body.last_doc_path === 'string') data.last_doc_path = body.last_doc_path
    if (body.ui && typeof body.ui === 'object' && !Array.isArray(body.ui)) {
      const ui = body.ui as Record<string, unknown>
      if (typeof ui.sidebar_width === 'number' && Number.isFinite(ui.sidebar_width)) {
        data.ui.sidebar_width = Math.round(ui.sidebar_width)
      }
      if (typeof ui.graph_mode === 'string') data.ui.graph_mode = ui.graph_mode
      if (
        typeof ui.custom_theme_color === 'string' &&
        /^#[0-9a-fA-F]{6}$/.test(ui.custom_theme_color)
      ) {
        data.ui.custom_theme_color = ui.custom_theme_color
      }
      const numericUi: Array<[string, number, number]> = [
        ['view_font_size', 13, 20],
        ['ui_font_size', 12, 17],
      ]
      for (const [key, min, max] of numericUi) {
        const value = ui[key]
        if (typeof value === 'number' && Number.isFinite(value)) {
          data.ui[key] = Math.min(max, Math.max(min, value))
        }
      }
    }
    if (body.editor && typeof body.editor === 'object' && !Array.isArray(body.editor)) {
      const editor = body.editor as Record<string, unknown>
      if (typeof editor.autosave === 'boolean') data.editor.autosave = editor.autosave
      if (
        typeof editor.autosave_debounce_ms === 'number' &&
        Number.isFinite(editor.autosave_debounce_ms)
      ) {
        data.editor.autosave_debounce_ms = Math.max(100, Math.round(editor.autosave_debounce_ms))
      }
    }
    if (body.cache && typeof body.cache === 'object' && !Array.isArray(body.cache)) {
      const cache = body.cache as Record<string, unknown>
      if (
        typeof cache.doc_max_age_ms === 'number' &&
        Number.isFinite(cache.doc_max_age_ms)
      ) {
        data.cache.doc_max_age_ms = Math.min(
          300_000,
          Math.max(5_000, Math.round(cache.doc_max_age_ms / 1000) * 1000),
        )
      }
      if (
        typeof cache.doc_max_entries === 'number' &&
        Number.isFinite(cache.doc_max_entries)
      ) {
        data.cache.doc_max_entries = Math.min(
          120,
          Math.max(8, Math.round(cache.doc_max_entries)),
        )
      }
    }
    return savePreferences(config, data)
  }

  @Get('vault')
  readVault() {
    const config = ctx().config
    const db = connect(config.indexDbPath)
    try {
      ensureSchema(db)
      const row = all<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM documents')[0]
      return {
        path: config.vault,
        default_path: config.defaultVault,
        exists: existsSync(config.vault) && statSync(config.vault).isDirectory(),
        document_count: Number(row?.c ?? 0),
      }
    } finally {
      db.close()
    }
  }

  @Put('vault')
  async switchVault(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    if (typeof body.path !== 'string' || !body.path.trim()) {
      throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    }
    const canonical = await ctx().switchVault(body.path.trim())
    return { accepted: true, path: canonical, rebuild_started: true, restart_required: false }
  }

  @Get('themes')
  listThemes() {
    const items: Array<Record<string, unknown>> = BUILTIN_THEMES.map((item) => ({ ...item }))
    for (const path of themeFiles()) {
      const id = path.split(/[\\/]/).pop()!.replace(/\.css$/, '')
      items.push({ id, name: themeName(path), builtin: false })
    }
    return { items }
  }

  @Get('themes/:themeFile')
  @Header('Content-Type', 'text/css; charset=utf-8')
  themeCss(@Param('themeFile') themeFile: string) {
    const config = ctx().config
    if (!themeFile.endsWith('.css')) {
      throw new ApiError(404, 'NOT_FOUND', 'theme not found')
    }
    const themeId = themeFile.slice(0, -4)
    if (!THEME_ID_RE.test(themeId)) {
      throw new ApiError(400, 'BAD_REQUEST', 'invalid theme id')
    }
    if (BUILTIN_IDS.has(themeId)) {
      throw new ApiError(404, 'NOT_FOUND', 'built-in themes are bundled with the frontend')
    }
    const path = join(config.themesPath, `${themeId}.css`)
    if (!existsSync(path) || !statSync(path).isFile()) {
      throw new ApiError(404, 'NOT_FOUND', `theme not found: ${themeId}`)
    }
    let text: string
    try {
      text = readFileSync(path, 'utf8')
    } catch (error) {
      throw new ApiError(404, 'NOT_FOUND', `theme could not be read: ${errorMessage(error)}`)
    }
    const css = sanitizeThemeCss(themeId, text)
    if (!css) {
      throw new ApiError(422, 'INVALID_THEME', 'theme contains no allowed color tokens')
    }
    return css
  }

  @Post('system/pick-folder')
  @HttpCode(200)
  pickFolder() {
    return ctx().imports.pickFolder()
  }

  @Get('system/path')
  resolvePath(@Query('path') rawPath?: string) {
    let rel: string
    try {
      rel = normalizeRelPath(stringParam(rawPath, 'path'))
    } catch (error) {
      throw new ApiError(400, 'INVALID_PATH', errorMessage(error))
    }
    let target: string
    try {
      target = resolveInRoot(ctx().config.vault, rel)
    } catch (error) {
      throw new ApiError(403, 'PATH_OUTSIDE_VAULT', errorMessage(error))
    }
    if (!existsSync(target)) {
      throw new ApiError(404, 'NOT_FOUND', `path not found: ${rel}`)
    }
    return { path: target, relative: rel }
  }

  @Post('workspace/inspect')
  @HttpCode(200)
  inspectWorkspace(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    if (typeof body.path !== 'string' || !body.path.trim()) {
      throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    }
    let root: string
    try {
      root = canonicalAbsolutePath(body.path.trim())
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', errorMessage(error))
    }
    if (!existsSync(root)) {
      throw new ApiError(404, 'NOT_FOUND', `folder does not exist: ${root}`)
    }
    if (!statSync(root).isDirectory()) {
      throw new ApiError(400, 'BAD_REQUEST', `not a directory: ${root}`)
    }
    return inspectWorkspaceFolder(root, ctx().config.ignoreDirs)
  }
}
