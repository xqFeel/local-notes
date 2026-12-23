import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  opendirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import type { AppConfig } from '../config'
import { ApiError } from '../errors'
import { cleanupNoteAssets } from '../vault/assets'
import { dumpFlow, isFlowName, validateFlow } from '../vault/flows'
import {
  canonicalAbsolutePath,
  isInside,
  isMarkdownName,
  nextAvailableSiblingName,
  normalizeRelPath,
  PathError,
  resolveInRoot,
} from '../vault/paths'
import { withNoteId } from '../vault/notes'
import {
  ALLOWED_IMAGE_SUFFIXES,
  atomicWriteText,
  readText,
  rememberSelfWrite,
  saveAsset,
  sha256Bytes,
} from '../vault/writer'

export type LinkedPermission = 'readonly' | 'edit' | 'full'
export type LinkedAccess = 'read' | 'edit-content' | 'full'

export interface LinkedGroup {
  id: string
  path: string
  permission: LinkedPermission
  addedAt: string
}

interface LinkedStoreFile {
  version: number
  groups: LinkedGroup[]
}

const PERMISSIONS: LinkedPermission[] = ['readonly', 'edit', 'full']
const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}

function validatePermission(value: unknown): LinkedPermission {
  if (typeof value === 'string' && (PERMISSIONS as string[]).includes(value)) {
    return value as LinkedPermission
  }
  throw new ApiError(400, 'INVALID_PERMISSION', 'permission must be readonly, edit or full')
}

function pathKey(value: string): string {
  return process.platform === 'win32' ? value.toLowerCase() : value
}

export class LinkedGroupsService {
  private readonly config: AppConfig
  private storeCache: {
    path: string
    mtimeMs: number
    size: number
    groups: LinkedGroup[]
  } | null = null

  constructor(config: AppConfig) {
    this.config = config
  }

  private storePath(): string {
    return join(this.config.vault, '.notes', 'linked-groups.json')
  }

  private parseGroups(parsed: unknown): LinkedGroup[] {
    const raw = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { groups?: unknown }).groups)
        ? ((parsed as { groups: unknown[] }).groups)
        : []
    const groups: LinkedGroup[] = []
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      if (typeof record.id !== 'string' || typeof record.path !== 'string' || !record.path) continue
      groups.push({
        id: record.id,
        path: record.path,
        permission:
          typeof record.permission === 'string' && (PERMISSIONS as string[]).includes(record.permission)
            ? (record.permission as LinkedPermission)
            : 'readonly',
        addedAt: typeof record.addedAt === 'string' ? record.addedAt : new Date().toISOString(),
      })
    }
    return groups
  }

  private load(): LinkedGroup[] {
    const path = this.storePath()
    let stat
    try {
      stat = statSync(path)
    } catch {
      this.storeCache = null
      return []
    }
    const cached = this.storeCache
    if (
      cached &&
      cached.path === path &&
      cached.mtimeMs === stat.mtimeMs &&
      cached.size === stat.size
    ) {
      return cached.groups.map((group) => ({ ...group }))
    }
    let groups: LinkedGroup[]
    try {
      groups = this.parseGroups(JSON.parse(readFileSync(path, 'utf8')))
    } catch {
      // Do not cache transient read/parse failures; retry on the next call.
      this.storeCache = null
      return []
    }
    this.storeCache = { path, mtimeMs: stat.mtimeMs, size: stat.size, groups }
    return groups.map((group) => ({ ...group }))
  }

  private save(groups: LinkedGroup[]): void {
    const file: LinkedStoreFile = { version: 1, groups }
    const path = this.storePath()
    atomicWriteText(path, JSON.stringify(file, null, 2) + '\n')
    try {
      const stat = statSync(path)
      this.storeCache = {
        path,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        groups: groups.map((group) => ({ ...group })),
      }
    } catch {
      this.storeCache = null
    }
  }

  private statusOf(group: LinkedGroup): 'ok' | 'missing' | 'unreadable' {
    try {
      const stat = statSync(group.path)
      if (!stat.isDirectory()) return 'missing'
    } catch {
      return 'missing'
    }
    try {
      // Open the directory handle without enumerating every entry: this still
      // performs a real readability check on Windows and POSIX.
      const dir = opendirSync(group.path)
      dir.closeSync()
      return 'ok'
    } catch {
      return 'unreadable'
    }
  }

  list(): { items: Array<LinkedGroup & { status: string }> } {
    return {
      items: this.load().map((group) => ({ ...group, status: this.statusOf(group) })),
    }
  }

  get(id: string): LinkedGroup {
    const group = this.load().find((item) => item.id === id)
    if (!group) throw new ApiError(404, 'GROUP_NOT_FOUND', `linked group not found: ${id}`)
    return group
  }

  create(rawPath: string, rawPermission?: unknown): LinkedGroup & { existing?: boolean } {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      throw new ApiError(400, 'INVALID_PATH', 'path is empty')
    }
    let canonical: string
    try {
      canonical = canonicalAbsolutePath(rawPath)
    } catch (error) {
      throw new ApiError(400, 'INVALID_PATH', error instanceof Error ? error.message : String(error))
    }
    if (!existsSync(canonical)) {
      throw new ApiError(404, 'PATH_NOT_FOUND', `path not found: ${rawPath}`)
    }
    if (!statSync(canonical).isDirectory()) {
      throw new ApiError(400, 'BAD_REQUEST', `not a directory: ${rawPath}`)
    }
    const permission = rawPermission === undefined ? 'readonly' : validatePermission(rawPermission)
    const groups = this.load()
    const existing = groups.find((group) => pathKey(group.path) === pathKey(canonical))
    if (existing) return { ...existing, existing: true }
    const group: LinkedGroup = {
      id: `grp-${randomBytes(4).toString('hex')}`,
      path: canonical,
      permission,
      addedAt: new Date().toISOString(),
    }
    groups.push(group)
    this.save(groups)
    return group
  }

  updatePermission(id: string, rawPermission: unknown): LinkedGroup {
    const permission = validatePermission(rawPermission)
    const groups = this.load()
    const index = groups.findIndex((group) => group.id === id)
    if (index < 0) throw new ApiError(404, 'GROUP_NOT_FOUND', `linked group not found: ${id}`)
    groups[index] = { ...groups[index], permission }
    this.save(groups)
    return groups[index]
  }

  remove(id: string): void {
    const groups = this.load()
    const next = groups.filter((group) => group.id !== id)
    if (next.length === groups.length) {
      throw new ApiError(404, 'GROUP_NOT_FOUND', `linked group not found: ${id}`)
    }
    this.save(next)
  }

  assertPermission(group: LinkedGroup, access: LinkedAccess): void {
    if (access === 'read') return
    if (access === 'edit-content') {
      if (group.permission !== 'edit' && group.permission !== 'full') {
        throw new ApiError(
          403,
          'PERMISSION_DENIED',
          '当前引用组为只读模式，只能查看内容，不能修改文件',
        )
      }
      return
    }
    if (group.permission !== 'full') {
      throw new ApiError(
        403,
        'PERMISSION_DENIED',
        '当前引用组没有全部授权，不能新建、重命名、移动、删除文件或上传附件',
      )
    }
  }

  private requireRoot(group: LinkedGroup): void {
    const status = this.statusOf(group)
    if (status === 'missing') {
      throw new ApiError(404, 'GROUP_PATH_MISSING', `引用组路径不存在：${group.path}`)
    }
    if (status === 'unreadable') {
      throw new ApiError(403, 'GROUP_UNREADABLE', `引用组路径无法读取：${group.path}`)
    }
  }

  private resolveTarget(
    group: LinkedGroup,
    rawPath: string,
    options: { allowEmpty?: boolean } = {},
  ): { rel: string; target: string } {
    this.requireRoot(group)
    let rel: string
    try {
      rel = normalizeRelPath(rawPath, options)
    } catch (error) {
      throw new ApiError(400, 'INVALID_PATH', error instanceof Error ? error.message : String(error))
    }
    let target: string
    try {
      target = resolveInRoot(group.path, rel, options)
    } catch (error) {
      if (error instanceof PathError) {
        throw new ApiError(403, 'PATH_OUTSIDE_GROUP', error.message)
      }
      throw error
    }
    return { rel, target }
  }

  private scanNodes(
    directory: string,
    root: string,
    recurse: boolean,
    ignored: Set<string>,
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
        const children = recurse ? this.scanNodes(full, root, true, ignored) : []
        nodes.push(this.baseNode(full, entry.name, root, 'dir', children))
      } else if (entry.isFile()) {
        if (!isMarkdownName(entry.name) && !isFlowName(entry.name)) continue
        nodes.push(this.baseNode(full, entry.name, root, 'file'))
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

  private baseNode(
    full: string,
    name: string,
    root: string,
    type: 'dir' | 'file',
    children?: Array<Record<string, unknown>>,
  ): Record<string, unknown> {
    let mtime = 0
    let size: number | undefined
    try {
      const stat = statSync(full, { bigint: true })
      mtime = Number(stat.mtimeNs)
      if (type === 'file') size = Number(stat.size)
    } catch {
      // Keep zeroed metadata if metadata becomes unavailable mid-scan.
    }
    const rel = relative(root, full).split(sep).join('/')
    const node: Record<string, unknown> = {
      name,
      path: rel,
      type,
      mtime_ns: mtime,
    }
    if (type === 'dir') {
      node.children = children ?? []
      return node
    }
    node.size = size ?? 0
    const markdown = isMarkdownName(name)
    const flow = isFlowName(name)
    node.is_markdown = markdown
    node.fileKind = markdown ? 'markdown' : flow ? 'flow' : 'other'
    return node
  }

  tree(
    id: string,
    rawSubpath?: string | null,
  ): Record<string, unknown> {
    const group = this.get(id)
    const status = this.statusOf(group)
    if (status !== 'ok') {
      return {
        id: group.id,
        path: group.path,
        permission: group.permission,
        status,
        nodes: [],
      }
    }
    const ignored = new Set([...this.config.ignoreDirs, '.notes', 'assets'])
    try {
      if (rawSubpath !== undefined && rawSubpath !== null && rawSubpath !== '') {
        const { rel, target } = this.resolveTarget(group, rawSubpath, { allowEmpty: true })
        if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', 'path not found')
        if (!statSync(target).isDirectory()) {
          throw new ApiError(400, 'BAD_REQUEST', 'path is not a directory')
        }
        return {
          id: group.id,
          path: group.path,
          permission: group.permission,
          status: 'ok',
          subpath: rel,
          nodes: this.scanNodes(target, resolve(group.path), false, ignored),
        }
      }
      return {
        id: group.id,
        path: group.path,
        permission: group.permission,
        status: 'ok',
        nodes: this.scanNodes(resolve(group.path), resolve(group.path), true, ignored),
      }
    } catch (error) {
      if (error instanceof ApiError) throw error
      return {
        id: group.id,
        path: group.path,
        permission: group.permission,
        status: 'unreadable',
        nodes: [],
      }
    }
  }

  private fileTarget(group: LinkedGroup, rawPath: string): { rel: string; target: string } {
    const resolved = this.resolveTarget(group, rawPath)
    const name = resolved.rel.split('/').pop() ?? ''
    if (!isMarkdownName(name) && !isFlowName(name)) {
      throw new ApiError(400, 'INVALID_PATH', `unsupported linked file: ${rawPath}`)
    }
    return resolved
  }

  private markdownPayload(
    rel: string,
    target: string,
    content: string,
    hash?: string,
  ): Record<string, unknown> {
    const data = Buffer.from(content, 'utf8')
    return {
      kind: 'markdown',
      path: rel,
      content,
      mtime_ns: Number(statSync(target, { bigint: true }).mtimeNs),
      size: data.length,
      hash: hash ?? sha256Bytes(data),
    }
  }

  private flowPayload(
    rel: string,
    target: string,
    flow: Record<string, unknown>,
    hash?: string,
  ): Record<string, unknown> {
    const text = JSON.stringify(flow, null, 2) + '\n'
    return {
      kind: 'flow',
      path: rel,
      flow,
      hash: hash ?? sha256Bytes(Buffer.from(text, 'utf8')),
      mtime_ns: Number(statSync(target, { bigint: true }).mtimeNs),
    }
  }

  readFile(id: string, rawPath: string): Record<string, unknown> {
    const group = this.get(id)
    this.assertPermission(group, 'read')
    const { rel, target } = this.fileTarget(group, rawPath)
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `file not found: ${rel}`)
    if (!statSync(target).isFile()) throw new ApiError(400, 'BAD_REQUEST', `not a file: ${rel}`)

    if (isFlowName(rel)) {
      let text: string
      let raw: Buffer
      try {
        const read = readText(target)
        text = read.text
        raw = read.raw
      } catch {
        throw new ApiError(415, 'UNSUPPORTED_MEDIA', '流程文件不是有效的 UTF-8 文本')
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new ApiError(400, 'FLOW_INVALID', `流程文件不是有效的 JSON：${message}`)
      }
      const flow = validateFlow(parsed)
      return {
        kind: 'flow',
        path: rel,
        flow,
        hash: sha256Bytes(raw),
        mtime_ns: Number(statSync(target, { bigint: true }).mtimeNs),
      }
    }

    let text: string
    let raw: Buffer
    try {
      const read = readText(target)
      text = read.text
      raw = read.raw
    } catch {
      throw new ApiError(415, 'UNSUPPORTED_MEDIA', 'file is not valid UTF-8')
    }
    return {
      kind: 'markdown',
      path: rel,
      content: text,
      mtime_ns: Number(statSync(target, { bigint: true }).mtimeNs),
      size: raw.length,
      hash: sha256Bytes(raw),
    }
  }

  writeFileContent(id: string, body: Record<string, unknown>): Record<string, unknown> {
    const group = this.get(id)
    this.assertPermission(group, 'edit-content')
    if (typeof body.path !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    const { rel, target } = this.fileTarget(group, body.path)
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `file not found: ${rel}`)
    if (!statSync(target).isFile()) throw new ApiError(400, 'BAD_REQUEST', `not a file: ${rel}`)
    const baseHash = typeof body.base_hash === 'string' ? body.base_hash : null

    if (isFlowName(rel)) {
      const flow = validateFlow(body.flow)
      const text = dumpFlow(flow)
      const newHash = sha256Bytes(Buffer.from(text, 'utf8'))
      let currentHash: string | null = null
      try {
        currentHash = sha256Bytes(readFileSync(target))
      } catch {
        currentHash = null
      }
      if (baseHash && currentHash !== baseHash) {
        throw new ApiError(409, 'CONFLICT', 'flow changed on disk since it was opened')
      }
      if (!baseHash && currentHash === newHash) {
        return this.flowPayload(rel, target, flow, newHash)
      }
      atomicWriteText(target, text)
      rememberSelfWrite(`${id}:${rel}`, newHash)
      return this.flowPayload(rel, target, flow, newHash)
    }

    if (typeof body.content !== 'string') {
      throw new ApiError(400, 'BAD_REQUEST', 'content is required')
    }
    const content = body.content
    const raw = Buffer.from(content, 'utf8')
    const newHash = sha256Bytes(raw)
    let currentRaw: Buffer | null = null
    try {
      currentRaw = readFileSync(target)
    } catch {
      currentRaw = null
    }
    const currentHash = currentRaw ? sha256Bytes(currentRaw) : null
    if (baseHash) {
      if (currentRaw === null || currentHash !== baseHash) {
        throw new ApiError(409, 'CONFLICT', 'file changed on disk since it was opened')
      }
      if (currentHash === newHash) {
        return this.markdownPayload(rel, target, content, newHash)
      }
    } else if (currentHash === newHash) {
      return this.markdownPayload(rel, target, content, newHash)
    }
    atomicWriteText(target, content)
    rememberSelfWrite(`${id}:${rel}`, newHash)
    return this.markdownPayload(rel, target, content, newHash)
  }

  createFile(id: string, body: Record<string, unknown>): Record<string, unknown> {
    const group = this.get(id)
    this.assertPermission(group, 'full')
    if (typeof body.path !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    const { rel, target } = this.fileTarget(group, body.path)
    if (existsSync(target)) throw new ApiError(409, 'CONFLICT', `file already exists: ${rel}`)

    if (isFlowName(rel)) {
      const flow = validateFlow(body.flow)
      atomicWriteText(target, dumpFlow(flow))
      return this.flowPayload(rel, target, flow)
    }
    const content = withNoteId(typeof body.content === 'string' ? body.content : '')
    atomicWriteText(target, content)
    return this.markdownPayload(rel, target, content)
  }

  renameFile(id: string, body: Record<string, unknown>): { from: string; to: string } {
    const group = this.get(id)
    this.assertPermission(group, 'full')
    const fromRaw = (body.from ?? body.source) as unknown
    const toRaw = (body.to ?? body.target) as unknown
    if (typeof fromRaw !== 'string' || typeof toRaw !== 'string') {
      throw new ApiError(400, 'BAD_REQUEST', 'from and to are required')
    }
    const source = this.fileTarget(group, fromRaw)
    const targetInfo = this.fileTarget(group, toRaw)
    const sourceFlow = isFlowName(source.rel)
    const targetFlow = isFlowName(targetInfo.rel)
    if (sourceFlow !== targetFlow) {
      throw new ApiError(400, 'INVALID_PATH', 'cannot change file type while renaming')
    }
    if (!existsSync(source.target)) {
      throw new ApiError(404, 'NOT_FOUND', `file not found: ${source.rel}`)
    }
    if (!statSync(source.target).isFile()) {
      throw new ApiError(400, 'BAD_REQUEST', `not a file: ${source.rel}`)
    }
    if (source.target === targetInfo.target) {
      throw new ApiError(400, 'BAD_REQUEST', 'source and target are the same')
    }
    if (existsSync(targetInfo.target)) {
      throw new ApiError(409, 'CONFLICT', `target already exists: ${targetInfo.rel}`)
    }
    mkdirSync(dirname(targetInfo.target), { recursive: true })
    renameSync(source.target, targetInfo.target)
    return { from: source.rel, to: targetInfo.rel }
  }

  deleteFile(id: string, rawPath: string): void {
    const group = this.get(id)
    this.assertPermission(group, 'full')
    const { rel, target } = this.fileTarget(group, rawPath)
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `file not found: ${rel}`)
    if (!statSync(target).isFile()) throw new ApiError(400, 'BAD_REQUEST', `not a file: ${rel}`)
    let content = ''
    if (isMarkdownName(rel)) {
      try {
        content = readFileSync(target, 'utf8')
      } catch {
        content = ''
      }
    }
    unlinkSync(target)
    if (isMarkdownName(rel)) cleanupNoteAssets(group.path, target, content)
  }

  private folderTarget(group: LinkedGroup, rawPath: string): { rel: string; target: string } {
    return this.resolveTarget(group, rawPath)
  }

  createFolder(id: string, body: Record<string, unknown>): { path: string } {
    const group = this.get(id)
    this.assertPermission(group, 'full')
    if (typeof body.path !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    const requested = this.folderTarget(group, body.path)
    const rel = nextAvailableSiblingName(requested.rel, (candidate) =>
      existsSync(this.folderTarget(group, candidate).target),
    )
    const { target } = this.folderTarget(group, rel)
    try {
      mkdirSync(target, { recursive: true })
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', error instanceof Error ? error.message : String(error))
    }
    return { path: rel }
  }

  renameFolder(id: string, body: Record<string, unknown>): { from: string; to: string } {
    const group = this.get(id)
    this.assertPermission(group, 'full')
    const fromRaw = (body.from ?? body.source) as unknown
    const toRaw = (body.to ?? body.target) as unknown
    if (typeof fromRaw !== 'string' || typeof toRaw !== 'string') {
      throw new ApiError(400, 'BAD_REQUEST', 'from and to are required')
    }
    const source = this.folderTarget(group, fromRaw)
    const target = this.folderTarget(group, toRaw)
    if (!existsSync(source.target)) {
      throw new ApiError(404, 'NOT_FOUND', `folder not found: ${source.rel}`)
    }
    if (!statSync(source.target).isDirectory()) {
      throw new ApiError(400, 'BAD_REQUEST', `not a folder: ${source.rel}`)
    }
    if (source.target === target.target) {
      throw new ApiError(400, 'BAD_REQUEST', 'source and target are the same')
    }
    if (existsSync(target.target)) {
      throw new ApiError(409, 'CONFLICT', `target already exists: ${target.rel}`)
    }
    if (isInside(source.target, target.target) && source.target !== target.target) {
      throw new ApiError(400, 'BAD_REQUEST', 'cannot move a folder into itself')
    }
    try {
      mkdirSync(dirname(target.target), { recursive: true })
      renameSync(source.target, target.target)
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', error instanceof Error ? error.message : String(error))
    }
    return { from: source.rel, to: target.rel }
  }

  deleteFolder(id: string, rawPath: string, recursive = false): void {
    const group = this.get(id)
    this.assertPermission(group, 'full')
    const { rel, target } = this.folderTarget(group, rawPath)
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `folder not found: ${rel}`)
    if (!statSync(target).isDirectory()) {
      throw new ApiError(400, 'BAD_REQUEST', `not a folder: ${rel}`)
    }
    if (recursive) {
      try {
        rmSync(target, { recursive: true, force: true })
      } catch (error) {
        throw new ApiError(
          400,
          'BAD_REQUEST',
          error instanceof Error ? error.message : String(error),
        )
      }
      return
    }
    const entries = readdirSync(target)
    const visible = entries.filter((entry) => entry !== 'assets')
    if (visible.length > 0) {
      throw new ApiError(409, 'FOLDER_NOT_EMPTY', `folder is not empty: ${rel}`)
    }
    try {
      const assetsDir = join(target, 'assets')
      if (existsSync(assetsDir)) rmSync(assetsDir, { recursive: true, force: true })
      rmdirSync(target)
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', error instanceof Error ? error.message : String(error))
    }
  }

  uploadAsset(
    id: string,
    notePathRaw: string,
    file: { originalname?: string; mimetype?: string; buffer: Buffer },
    maxAssetMb: number,
  ): Record<string, unknown> {
    const group = this.get(id)
    this.assertPermission(group, 'full')
    if (typeof notePathRaw !== 'string') {
      throw new ApiError(400, 'BAD_REQUEST', 'note_path is required')
    }
    const { rel, target } = this.folderTarget(group, notePathRaw)
    if (!isMarkdownName(rel)) {
      throw new ApiError(400, 'INVALID_PATH', `not a markdown file: ${notePathRaw}`)
    }
    if (!existsSync(target) || !statSync(target).isFile()) {
      throw new ApiError(404, 'NOT_FOUND', `note not found: ${rel}`)
    }
    const data = file.buffer ?? Buffer.alloc(0)
    const maxBytes = maxAssetMb * 1024 * 1024
    if (data.length > maxBytes) {
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', `asset exceeds ${maxAssetMb} MB`)
    }
    let destination: string
    try {
      destination = saveAsset(
        target,
        file.originalname,
        file.mimetype,
        data,
        group.path,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('escapes root')) {
        throw new ApiError(403, 'PATH_OUTSIDE_GROUP', message)
      }
      throw new ApiError(415, 'UNSUPPORTED_MEDIA', message)
    }
    const destinationRel = relative(resolve(group.path), destination).split(sep).join('/')
    return {
      path: destinationRel,
      url: `/api/linked-groups/${encodeURIComponent(group.id)}/asset?path=${encodeURIComponent(destinationRel)}`,
      size: data.length,
    }
  }

  readAsset(id: string, rawPath: string): { target: string; contentType: string } {
    const group = this.get(id)
    this.assertPermission(group, 'read')
    const { rel, target } = this.resolveTarget(group, rawPath)
    const suffix = extname(rel).toLowerCase()
    if (!ALLOWED_IMAGE_SUFFIXES.has(suffix)) {
      throw new ApiError(415, 'UNSUPPORTED_MEDIA', 'not an allowed asset type')
    }
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `asset not found: ${rel}`)
    if (!statSync(target).isFile()) throw new ApiError(400, 'BAD_REQUEST', `not a file: ${rel}`)
    return { target, contentType: CONTENT_TYPES[suffix] ?? 'application/octet-stream' }
  }
}

export function isLinkedContentType(path: string): boolean {
  const name = path.split(/[\\/]/).pop() ?? ''
  return isMarkdownName(name) || isFlowName(name)
}
