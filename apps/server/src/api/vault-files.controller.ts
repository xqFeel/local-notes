import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import type { Response } from 'express'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  rmdirSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { extname, relative, resolve, sep } from 'node:path'
import { ctx } from '../context'
import { ApiError } from '../errors'
import type { PathChange } from '../index/index.service'
import { revealTarget } from '../reveal'
import { cleanupNoteAssets } from '../vault/assets'
import { exportVaultPath } from '../vault/exporter'
import { moveErrorMessage, movePath } from '../vault/fsMove'
import {
  isInside,
  nextAvailableSiblingName,
  normalizeRelPath,
  PathError,
  resolveInRoot,
} from '../vault/paths'
import {
  ALLOWED_IMAGE_SUFFIXES,
  atomicWriteText,
  readText,
  rememberSelfWrite,
  saveAsset,
  sha256Bytes,
} from '../vault/writer'
import { buildTree } from '../vault/tree'
import { invalidateTreeCache } from '../vault/treeCache'
import {
  bodyRecord,
  errorMessage,
  stringParam,
  vaultFolderTarget,
  vaultMarkdownTarget,
} from './helpers'

function filePayload(
  rel: string,
  target: string,
  text: string,
  hash?: string,
): Record<string, unknown> {
  const data = Buffer.from(text, 'utf8')
  return {
    path: rel,
    content: text,
    mtime_ns: Number(statSync(target, { bigint: true }).mtimeNs),
    size: data.length,
    hash: hash ?? sha256Bytes(data),
  }
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code
}

@Controller('api')
export class VaultFilesController {
  // ---- tree ----------------------------------------------------------
  @Get('tree')
  tree(@Query('path') path?: string) {
    const config = ctx().config
    try {
      return buildTree(config, path)
    } catch (error) {
      if (error instanceof ApiError) throw error
      if (errorCode(error) === 'ENOENT') throw new ApiError(404, 'NOT_FOUND', 'path not found')
      throw error
    }
  }

  // ---- folders -------------------------------------------------------
  @Post('folders')
  createFolder(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    const requested = vaultFolderTarget(stringParam(body.path, 'path'))
    const rel = nextAvailableSiblingName(requested.rel, (candidate) =>
      existsSync(vaultFolderTarget(candidate).target),
    )
    ctx().locks.assertWritable(rel, '创建')
    const { target } = vaultFolderTarget(rel)
    try {
      mkdirSync(target, { recursive: true })
    } catch (error) {
      if (errorCode(error) === 'EEXIST') {
        throw new ApiError(409, 'CONFLICT', `folder already exists: ${rel}`)
      }
      throw new ApiError(400, 'BAD_REQUEST', errorMessage(error))
    }
    invalidateTreeCache()
    return { path: rel }
  }

  @Post('folders/rename')
  @HttpCode(200)
  async renameFolder(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    const source = vaultFolderTarget(stringParam(body.from, 'from'))
    const target = vaultFolderTarget(stringParam(body.to, 'to'))
    this.requireFolder(source.rel, source.target)
    if (source.target === target.target) {
      throw new ApiError(400, 'BAD_REQUEST', 'source and target are the same')
    }
    ctx().locks.assertTreeWritable(source.rel, '移动')
    ctx().locks.assertWritable(target.rel, '移动')
    if (existsSync(target.target)) {
      throw new ApiError(409, 'CONFLICT', `target already exists: ${target.rel}`)
    }
    if (isInside(source.target, target.target)) {
      throw new ApiError(400, 'BAD_REQUEST', 'cannot move a folder into itself')
    }
    try {
      await movePath(source.target, target.target)
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', moveErrorMessage(error))
    }
    invalidateTreeCache()
    return { from: source.rel, to: target.rel }
  }

  @Delete('folders')
  @HttpCode(204)
  deleteFolder(@Query('path') rawPath?: string, @Query('recursive') recursive?: string) {
    const { rel, target } = vaultFolderTarget(stringParam(rawPath, 'path'))
    this.requireFolder(rel, target)
    ctx().locks.assertTreeWritable(rel, '删除')
    const recursiveDelete = recursive === '1' || recursive === 'true'
    if (recursiveDelete) {
      try {
        rmSync(target, { recursive: true, force: true })
      } catch (error) {
        throw new ApiError(400, 'BAD_REQUEST', errorMessage(error))
      }
      invalidateTreeCache()
      return
    }
    const entries = readdirSync(target)
    if (entries.some((entry) => entry !== 'assets')) {
      throw new ApiError(409, 'FOLDER_NOT_EMPTY', `folder is not empty: ${rel}`)
    }
    try {
      const assetsDir = resolve(target, 'assets')
      if (existsSync(assetsDir)) rmSync(assetsDir, { recursive: true, force: true })
      rmdirSync(target)
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', errorMessage(error))
    }
    invalidateTreeCache()
  }

  private requireFolder(rel: string, target: string): void {
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `folder not found: ${rel}`)
    if (!statSync(target).isDirectory()) {
      throw new ApiError(400, 'BAD_REQUEST', `not a folder: ${rel}`)
    }
  }

  // ---- files ---------------------------------------------------------
  @Get('files/content')
  readContent(@Query('path') rawPath?: string) {
    const { rel, target } = vaultMarkdownTarget(stringParam(rawPath, 'path'))
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `file not found: ${rel}`)
    if (!statSync(target).isFile()) throw new ApiError(400, 'BAD_REQUEST', `not a file: ${rel}`)
    let read: { text: string; raw: Buffer }
    try {
      read = readText(target)
    } catch {
      throw new ApiError(415, 'UNSUPPORTED_MEDIA', 'file is not valid UTF-8')
    }
    return {
      path: rel,
      content: read.text,
      mtime_ns: Number(statSync(target, { bigint: true }).mtimeNs),
      size: read.raw.length,
      hash: sha256Bytes(read.raw),
    }
  }

  @Put('files/content')
  writeContent(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    if (typeof body.path !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    if (typeof body.content !== 'string') {
      throw new ApiError(400, 'BAD_REQUEST', 'content is required')
    }
    const { rel, target } = vaultMarkdownTarget(body.path)
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `file not found: ${rel}`)
    if (!statSync(target).isFile()) throw new ApiError(400, 'BAD_REQUEST', `not a file: ${rel}`)
    ctx().locks.assertWritable(rel, '修改')

    const content = body.content
    const newHash = sha256Bytes(Buffer.from(content, 'utf8'))
    const baseHash = typeof body.base_hash === 'string' ? body.base_hash : null
    let currentRaw: Buffer | null = null
    try {
      currentRaw = readFileSync(target)
    } catch {
      currentRaw = null
    }
    const currentHash = currentRaw ? sha256Bytes(currentRaw) : null
    if (baseHash) {
      if (!currentRaw || currentHash !== baseHash) {
        throw new ApiError(409, 'CONFLICT', 'file changed on disk since it was opened')
      }
      if (currentHash === newHash) return filePayload(rel, target, content, newHash)
    } else if (currentHash === newHash) {
      return filePayload(rel, target, content, newHash)
    }
    atomicWriteText(target, content)
    rememberSelfWrite(rel, newHash)
    return filePayload(rel, target, content, newHash)
  }

  @Post('files')
  createFile(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    if (typeof body.path !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    const { rel, target } = vaultMarkdownTarget(body.path)
    if (existsSync(target)) throw new ApiError(409, 'CONFLICT', `file already exists: ${rel}`)
    ctx().locks.assertWritable(rel, '创建')
    const content = typeof body.content === 'string' ? body.content : ''
    atomicWriteText(target, content)
    return filePayload(rel, target, content)
  }

  @Post('files/rename')
  @HttpCode(200)
  async renameFile(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    const source = vaultMarkdownTarget(stringParam(body.from, 'from'))
    const target = vaultMarkdownTarget(stringParam(body.to, 'to'))
    if (!existsSync(source.target)) {
      throw new ApiError(404, 'NOT_FOUND', `file not found: ${source.rel}`)
    }
    if (existsSync(target.target)) {
      throw new ApiError(409, 'CONFLICT', `target already exists: ${target.rel}`)
    }
    ctx().locks.assertWritable(source.rel, '移动')
    ctx().locks.assertWritable(target.rel, '移动')
    try {
      await movePath(source.target, target.target)
    } catch (error) {
      throw new ApiError(400, 'BAD_REQUEST', moveErrorMessage(error))
    }
    invalidateTreeCache()
    let changes: PathChange[] = []
    try {
      changes = await ctx().indexService.indexPaths([source.target, target.target])
    } catch {
      // Watcher reconciles afterwards.
    }
    if (changes.length > 0) ctx().broadcastChanges(changes, false)
    return { from: source.rel, to: target.rel }
  }

  @Delete('files')
  @HttpCode(204)
  async deleteFile(@Query('path') rawPath?: string) {
    const { rel, target } = vaultMarkdownTarget(stringParam(rawPath, 'path'))
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `file not found: ${rel}`)
    if (!statSync(target).isFile()) throw new ApiError(400, 'BAD_REQUEST', `not a file: ${rel}`)
    ctx().locks.assertWritable(rel, '删除')
    let content = ''
    try {
      content = readFileSync(target, 'utf8')
    } catch {
      content = ''
    }
    unlinkSync(target)
    invalidateTreeCache()
    cleanupNoteAssets(ctx().config.vault, target, content)
    let changes: PathChange[] = []
    try {
      changes = await ctx().indexService.indexPaths([target])
    } catch {
      // Watcher reconciles afterwards.
    }
    if (changes.length > 0) {
      ctx().broadcastChanges(changes, false)
    }
  }

  // ---- export --------------------------------------------------------
  @Get('export')
  exportPath(@Query('path') rawPath: string | undefined, @Res() res: Response) {
    const exported = exportVaultPath(ctx().config, stringParam(rawPath, 'path'))
    const fallback = exported.filename
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\]/g, '_')
    const encoded = encodeURIComponent(exported.filename).replace(
      /['()*]/g,
      (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    )
    res.setHeader('Content-Type', exported.contentType)
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`,
    )
    res.setHeader('Content-Length', String(exported.data.length))
    res.setHeader('Cache-Control', 'no-store')
    res.send(exported.data)
  }

  // ---- assets --------------------------------------------------------
  @Post('assets')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 100 * 1024 * 1024 } }))
  uploadAsset(
    @Body('note_path') notePath?: string,
    @UploadedFile() file?: { originalname: string; mimetype: string; buffer: Buffer },
  ) {
    if (!notePath) throw new ApiError(400, 'BAD_REQUEST', 'note_path is required')
    const { rel, target } = vaultMarkdownTarget(notePath)
    if (!existsSync(target) || !statSync(target).isFile()) {
      throw new ApiError(404, 'NOT_FOUND', `note not found: ${rel}`)
    }
    ctx().locks.assertWritable(rel, '修改')
    if (!file) throw new ApiError(400, 'BAD_REQUEST', 'file is required')
    const data = file.buffer ?? Buffer.alloc(0)
    const maxMb = ctx().config.maxAssetMb
    if (data.length > maxMb * 1024 * 1024) {
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', `asset exceeds ${maxMb} MB`)
    }
    let destination: string
    try {
      destination = saveAsset(target, file.originalname, file.mimetype, data, ctx().config.vault)
    } catch (error) {
      const message = errorMessage(error)
      if (message.includes('escapes root')) {
        throw new ApiError(403, 'PATH_OUTSIDE_VAULT', message)
      }
      throw new ApiError(415, 'UNSUPPORTED_MEDIA', message)
    }
    const relDest = relative(resolve(ctx().config.vault), destination).split(sep).join('/')
    return {
      path: relDest,
      url: `/api/assets?path=${encodeURIComponent(relDest)}`,
      size: data.length,
    }
  }

  @Post('assets/reveal')
  @HttpCode(200)
  async revealAsset(@Body() rawBody: unknown) {
    const body = bodyRecord(rawBody)
    const config = ctx().config
    let rel: string
    let target: string
    try {
      rel = normalizeRelPath(stringParam(body.path, 'path'))
      target = resolveInRoot(config.vault, rel)
    } catch (error) {
      if (error instanceof PathError) {
        throw new ApiError(403, 'PATH_OUTSIDE_VAULT', error.message)
      }
      throw error
    }
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `asset not found: ${rel}`)
    try {
      await revealTarget(target)
    } catch (error) {
      throw new ApiError(500, 'REVEAL_FAILED', errorMessage(error))
    }
    return { opened: true }
  }

  @Post('vault/reveal')
  @HttpCode(200)
  async revealVault() {
    const target = ctx().config.vault
    if (!existsSync(target)) throw new ApiError(404, 'NOT_FOUND', `vault not found: ${target}`)
    try {
      await revealTarget(target)
    } catch (error) {
      throw new ApiError(500, 'REVEAL_FAILED', errorMessage(error))
    }
    return { opened: true }
  }

  @Get('assets')
  readAsset(@Query('path') rawPath: string | undefined, @Res() res: Response) {
    const config = ctx().config
    let rel: string
    let target: string
    try {
      rel = normalizeRelPath(stringParam(rawPath, 'path'))
      target = resolveInRoot(config.vault, rel)
    } catch (error) {
      if (error instanceof ApiError) throw error
      if (error instanceof PathError) {
        throw new ApiError(403, 'PATH_OUTSIDE_VAULT', error.message)
      }
      throw error
    }
    const suffix = extname(rel).toLowerCase()
    if (!ALLOWED_IMAGE_SUFFIXES.has(suffix) && suffix !== '.css' && suffix !== '.js') {
      throw new ApiError(415, 'UNSUPPORTED_MEDIA', 'not an allowed asset type')
    }
    if (!existsSync(target) || !statSync(target).isFile()) {
      throw new ApiError(404, 'NOT_FOUND', `asset not found: ${rel}`)
    }
    res.sendFile(target)
  }
}
