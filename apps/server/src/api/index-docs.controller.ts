import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { ctx } from '../context'
import { ApiError } from '../errors'
import { globalGraph, localGraph } from '../graph'
import { all, connect, get, type Db } from '../index/db'
import {
  documentLinks,
  documentsForTag,
  getDocument,
  getDocumentByPath,
  getDocumentByNoteId,
  listDocumentRefs,
  listTags,
  resolveTarget,
  searchDocuments,
} from '../index/repository'
import { ensureSchema } from '../index/schema'
import { readFileSync } from 'node:fs'
import { vaultMarkdownTarget } from './helpers'
import { intParam } from './helpers'

function withDb<T>(work: (db: Db) => T): T {
  const db = connect(ctx().config.indexDbPath)
  try {
    ensureSchema(db)
    return work(db)
  } finally {
    db.close()
  }
}

function boolParam(value: unknown): boolean {
  if (typeof value !== 'string') return false
  return ['true', '1', 'yes', 'on'].includes(value.toLowerCase())
}

function requireDocument(db: Db, docId: number): Record<string, unknown> {
  const document = getDocument(db, docId)
  if (!document) throw new ApiError(404, 'NOT_FOUND', `document not found: ${docId}`)
  return document
}

@Controller('api')
export class IndexDocsController {
  // ---- index ---------------------------------------------------------
  @Get('index/status')
  indexStatus() {
    return ctx().indexService.status()
  }

  @Post('index/rebuild')
  @HttpCode(202)
  rebuildIndex() {
    if (!ctx().indexService.rebuildAsync()) {
      throw new ApiError(409, 'INDEX_BUSY', 'an index task is already running')
    }
    return { accepted: true, state: 'rebuilding' }
  }

  // ---- search / tags -------------------------------------------------
  @Get('search')
  search(
    @Query('q') q?: string,
    @Query('limit') limitRaw?: string,
    @Query('offset') offsetRaw?: string,
    @Query('tag') tag?: string,
    @Query('folder') folder?: string,
  ) {
    if (typeof q !== 'string' || q.length < 1) {
      throw new ApiError(400, 'BAD_REQUEST', 'q is required')
    }
    const limit = intParam(limitRaw, 20, { min: 1, max: 100, name: 'limit' })
    const offset = intParam(offsetRaw, 0, { min: 0, name: 'offset' })
    return withDb((db) =>
      searchDocuments(db, q, {
        limit,
        offset,
        tag: tag ?? null,
        folder: folder ?? null,
      }),
    )
  }

  @Get('tags')
  tags() {
    return withDb((db) => ({ items: listTags(db) }))
  }

  @Get('tags/:name/docs')
  tagDocuments(
    @Param('name') name: string,
    @Query('limit') limitRaw?: string,
    @Query('offset') offsetRaw?: string,
  ) {
    const limit = intParam(limitRaw, 20, { min: 1, max: 100, name: 'limit' })
    const offset = intParam(offsetRaw, 0, { min: 0, name: 'offset' })
    return withDb((db) => documentsForTag(db, name, { limit, offset }))
  }

  // ---- docs ----------------------------------------------------------
  @Get('docs/by-path')
  documentByPath(@Query('path') path?: string) {
    if (typeof path !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    return withDb((db) => {
      const document = getDocumentByPath(db, path)
      if (!document) throw new ApiError(404, 'NOT_FOUND', `document not found: ${path}`)
      return document
    })
  }

  @Get('docs/attachments')
  documentAttachments(@Query('path') rawPath?: string) {
    if (typeof rawPath !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'path is required')
    const config = ctx().config
    const { rel, target } = vaultMarkdownTarget(rawPath)
    if (!existsSync(target) || !statSync(target).isFile()) {
      throw new ApiError(404, 'NOT_FOUND', `note not found: ${rel}`)
    }
    const assetsDir = join(target, '..', 'assets')
    if (!existsSync(assetsDir) || !statSync(assetsDir).isDirectory()) {
      return { path: rel, assets_path: '', items: [] }
    }
    let content = ''
    try {
      content = readFileSync(target, 'utf8')
    } catch {
      content = ''
    }
    const vault = resolve(config.vault)
    const files: string[] = []
    const walk = (directory: string): void => {
      let entries
      try {
        entries = readdirSync(directory, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue
        const full = join(directory, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (entry.isFile()) files.push(full)
      }
    }
    walk(assetsDir)
    files.sort((a, b) => {
      const ap = relative(vault, a).split(sep).join('/')
      const bp = relative(vault, b).split(sep).join('/')
      return ap < bp ? -1 : ap > bp ? 1 : 0
    })
    const items = files.map((item) => ({
      name: item.split(/[\\/]/).pop() ?? '',
      path: relative(vault, item).split(sep).join('/'),
      size: Number(statSync(item).size),
      referenced: content.includes(item.split(/[\\/]/).pop() ?? ''),
    }))
    return {
      path: rel,
      assets_path: relative(vault, assetsDir).split(sep).join('/'),
      items,
    }
  }

  @Get('docs/by-ref')
  documentByRef(@Query('ref') ref?: string) {
    if (typeof ref !== 'string') throw new ApiError(400, 'BAD_REQUEST', 'ref is required')
    return withDb((db) => {
      const document = getDocumentByNoteId(db, ref)
      if (!document) throw new ApiError(404, 'NOT_FOUND', `document not found: ${ref}`)
      return document
    })
  }

  @Get('docs/refs')
  documentRefs() {
    return withDb((db) => listDocumentRefs(db))
  }

  @Get('docs/resolve-link')
  resolveLink(@Query('source') source?: string, @Query('target') target?: string) {
    if (typeof source !== 'string' || typeof target !== 'string') {
      throw new ApiError(400, 'BAD_REQUEST', 'source and target are required')
    }
    return withDb((db) => {
      const sourceDocument = getDocumentByPath(db, source)
      if (!sourceDocument) {
        throw new ApiError(404, 'NOT_FOUND', `document not found: ${source}`)
      }
      const targetBase = target.split('#', 1)[0]
      if (!targetBase) {
        return {
          resolved: true,
          path: sourceDocument.path,
          doc_id: Number(sourceDocument.id),
          candidates: [],
        }
      }
      const { targetId, candidates, resolved } = resolveTarget(db, source, targetBase)
      if (!resolved || targetId === null) {
        return { resolved: false, path: null, doc_id: null, candidates }
      }
      const document = getDocument(db, targetId)
      if (!document) {
        return { resolved: false, path: null, doc_id: null, candidates }
      }
      return {
        resolved: true,
        path: document.path,
        doc_id: targetId,
        candidates,
      }
    })
  }

  @Get('docs/:docId/links')
  documentRelations(@Param('docId') docIdRaw: string) {
    const docId = intParam(docIdRaw, 0, { min: 0, name: 'doc_id' })
    return withDb((db) => {
      requireDocument(db, docId)
      return documentLinks(db, docId)
    })
  }

  @Get('docs/:docId')
  document(@Param('docId') docIdRaw: string) {
    const docId = intParam(docIdRaw, 0, { min: 0, name: 'doc_id' })
    return withDb((db) => requireDocument(db, docId))
  }

  // ---- graph / stats -------------------------------------------------
  @Get('graph')
  graph(
    @Query('scope') scopeRaw?: string,
    @Query('doc') docRaw?: string,
    @Query('path') path?: string,
    @Query('depth') depthRaw?: string,
    @Query('limit') limitRaw?: string,
    @Query('tag') tag?: string,
    @Query('folder') folder?: string,
    @Query('q') q?: string,
    @Query('include_unresolved') includeUnresolvedRaw?: string,
  ) {
    const scope = scopeRaw ?? 'global'
    if (scope !== 'global' && scope !== 'local') {
      throw new ApiError(400, 'BAD_REQUEST', 'scope must be global or local')
    }
    let docId: number | undefined
    if (docRaw !== undefined && docRaw !== '') {
      docId = intParam(docRaw, 0, { min: 0, name: 'doc' })
    }
    const depth = intParam(depthRaw, 1, { min: 0, max: 50, name: 'depth' })
    const limit = intParam(limitRaw, 2000, { min: 1, max: 5000, name: 'limit' })
    const includeUnresolved = boolParam(includeUnresolvedRaw)

    return withDb((db) => {
      if (scope === 'local') {
        let center = docId
        if (center === undefined && path) {
          const document = getDocumentByPath(db, path)
          if (!document) throw new ApiError(404, 'NOT_FOUND', `document not found: ${path}`)
          center = Number(document.id)
        }
        if (center === undefined) {
          throw new ApiError(400, 'BAD_REQUEST', 'local graph requires doc or path')
        }
        const result = localGraph(db, center, {
          depth,
          limit,
          includeUnresolved,
        })
        if (result === null) {
          throw new ApiError(404, 'NOT_FOUND', `document not found: ${center}`)
        }
        return result
      }
      return globalGraph(db, {
        limit,
        tag: tag ?? null,
        folder: folder ?? null,
        query: q ?? null,
        includeUnresolved,
      })
    })
  }

  @Get('stats')
  stats() {
    return withDb((db) => {
      const documents = all<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM documents')[0]
      const tags = all<{ c: number }>(db, 'SELECT COUNT(DISTINCT tag_id) AS c FROM doc_tags')[0]
      const links = all<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM links WHERE resolved = 1')[0]
      const unresolved = all<{ c: number }>(
        db,
        'SELECT COUNT(*) AS c FROM links WHERE resolved = 0',
      )[0]
      const indexedRow = get<{ value: string | null }>(
        db,
        'SELECT MAX(indexed_at) AS value FROM documents',
      )
      return {
        documents: Number(documents?.c ?? 0),
        tags: Number(tags?.c ?? 0),
        links: Number(links?.c ?? 0),
        unresolved: Number(unresolved?.c ?? 0),
        indexed_at: indexedRow?.value ?? null,
      }
    })
  }
}
