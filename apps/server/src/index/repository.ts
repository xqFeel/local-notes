import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { all, get, run, type Db, type SqlParam } from './db'
import { PARSE_VERSION, casefold, normalizeSpace, normalizeTarget, type ParsedMarkdown } from '../vault/parser'

export interface DocumentRow {
  id: number
  path: string
  stem: string
  stem_norm: string
  note_id: string | null
  title: string
  frontmatter_title: string | null
  body_text: string
  parse_warnings: string
  mtime_ns: number
  size: number
  content_hash: string | null
  parse_version: number
  indexed_at: string
}

export interface Candidate {
  id: number
  path: string
}

function now(): string {
  return new Date().toISOString()
}

function cleanTarget(raw: string): string {
  const base = raw.includes('#') ? raw.slice(0, raw.indexOf('#')) : raw
  return normalizeTarget(base)
}

function deleteChildren(db: Db, docId: number): void {
  run(db, 'DELETE FROM docs_fts WHERE rowid = ?', [docId])
  run(db, 'DELETE FROM links WHERE source_doc_id = ?', [docId])
  run(db, 'DELETE FROM doc_tags WHERE doc_id = ?', [docId])
}

export function replaceDocument(
  db: Db,
  parsed: ParsedMarkdown,
  options: {
    mtimeNs: number
    size: number
    contentHash: string
    vaultRoot?: string
    onDuplicateRemoved?: (path: string) => void
  },
): number {
  const path = parsed.path
  const stemNorm = casefold(parsed.stem)
  const indexedAt = now()
  const warnings = [...(parsed.warnings ?? [])]
  let noteId = parsed.note_id

  if (noteId) {
    const duplicate = get<{ id: number; path: string }>(
      db,
      'SELECT id, path FROM documents WHERE note_id = ? AND path <> ?',
      [noteId, path],
    )
    if (duplicate) {
      // A moved file can be indexed before the watcher reports the old path as
      // deleted. If the old file no longer exists, drop its stale row instead
      // of treating the moved document as a duplicate.
      const stale =
        options.vaultRoot &&
        !existsSync(join(options.vaultRoot, ...duplicate.path.split('/')))
      if (stale) {
        deleteDocument(db, duplicate.path)
        options.onDuplicateRemoved?.(duplicate.path)
      } else {
        warnings.push({
          code: 'duplicate_note_id',
          message: `重复 note_id：${noteId}`,
          line: 1,
        })
        noteId = null
      }
    }
  }
  const warningsJson = JSON.stringify(warnings)

  const existing = get<{ id: number }>(db, 'SELECT id FROM documents WHERE path = ?', [path])
  let docId: number
  if (existing) {
    docId = Number(existing.id)
    run(
      db,
      `UPDATE documents
          SET stem = ?, stem_norm = ?, note_id = ?, title = ?,
              frontmatter_title = ?, body_text = ?, parse_warnings = ?,
              mtime_ns = ?, size = ?, content_hash = ?, parse_version = ?,
              indexed_at = ?
        WHERE id = ?`,
      [
        parsed.stem,
        stemNorm,
        noteId,
        parsed.title,
        parsed.frontmatter_title,
        parsed.body_text,
        warningsJson,
        options.mtimeNs,
        options.size,
        options.contentHash,
        PARSE_VERSION,
        indexedAt,
        docId,
      ],
    )
    deleteChildren(db, docId)
  } else {
    const result = run(
      db,
      `INSERT INTO documents(
        path, stem, stem_norm, note_id, title, frontmatter_title,
        body_text, parse_warnings, mtime_ns, size, content_hash,
        parse_version, indexed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        path,
        parsed.stem,
        stemNorm,
        noteId,
        parsed.title,
        parsed.frontmatter_title,
        parsed.body_text,
        warningsJson,
        options.mtimeNs,
        options.size,
        options.contentHash,
        PARSE_VERSION,
        indexedAt,
      ],
    )
    docId = result.lastInsertRowid
  }

  for (const link of parsed.links) {
    run(
      db,
      `INSERT OR IGNORE INTO links(
        source_doc_id, target_raw, target_norm, kind, resolved, line
      ) VALUES (?, ?, ?, ?, 0, ?)`,
      [docId, link.target_raw, link.target_norm, link.kind, link.line],
    )
  }

  for (const tag of parsed.tags) {
    const nameNorm = casefold(tag)
    run(db, 'INSERT OR IGNORE INTO tags(name, name_norm) VALUES (?, ?)', [tag, nameNorm])
    const tagRow = get<{ id: number }>(db, 'SELECT id FROM tags WHERE name_norm = ?', [nameNorm])
    if (tagRow) {
      run(db, 'INSERT OR IGNORE INTO doc_tags(doc_id, tag_id) VALUES (?, ?)', [
        docId,
        Number(tagRow.id),
      ])
    }
  }

  run(db, 'DELETE FROM docs_fts WHERE rowid = ?', [docId])
  run(db, 'INSERT INTO docs_fts(rowid, title, body) VALUES (?, ?, ?)', [
    docId,
    parsed.title,
    parsed.body_text,
  ])
  resolveOutgoingLinks(db, docId, path)
  return docId
}

export function deleteDocument(db: Db, path: string): boolean {
  const row = get<{ id: number }>(db, 'SELECT id FROM documents WHERE path = ?', [path])
  if (!row) return false
  const docId = Number(row.id)
  run(db, 'UPDATE links SET target_doc_id = NULL, resolved = 0 WHERE target_doc_id = ?', [docId])
  deleteChildren(db, docId)
  run(db, 'DELETE FROM documents WHERE id = ?', [docId])
  return true
}

export function pickCandidate(sourcePath: string, candidates: Candidate[]): Candidate | null {
  if (candidates.length === 0) return null
  if (candidates.length === 1) return candidates[0]
  const sourceDir = posix.dirname(sourcePath)
  const sameDir = candidates.filter((item) => posix.dirname(item.path) === sourceDir)
  if (sameDir.length === 1) return sameDir[0]
  const sourceTop = sourcePath.includes('/') ? sourcePath.split('/', 1)[0] : ''
  const sameTop = candidates.filter((item) => {
    const top = item.path.includes('/') ? item.path.split('/', 1)[0] : ''
    return top === sourceTop
  })
  if (sameTop.length === 1) return sameTop[0]
  return null
}

export function resolveTarget(
  db: Db,
  sourcePath: string,
  targetRaw: string,
): { targetId: number | null; candidates: string[]; resolved: number } {
  const target = cleanTarget(targetRaw)
  if (!target) return { targetId: null, candidates: [], resolved: 0 }

  if (target.includes('/')) {
    const sourceDir = posix.dirname(sourcePath)
    const rawCandidates = [posix.normalize(posix.join(sourceDir, target)), posix.normalize(target)]
    for (const candidate of rawCandidates) {
      if (candidate === '..' || candidate.startsWith('../') || candidate.startsWith('/')) continue
      const probes = [`${candidate}.md`, `${candidate}.markdown`, candidate]
      for (const pathCandidate of probes) {
        const row = get<{ id: number }>(
          db,
          'SELECT id FROM documents WHERE path COLLATE NOCASE = ?',
          [pathCandidate],
        )
        if (row) return { targetId: Number(row.id), candidates: [], resolved: 1 }
      }
    }
    return { targetId: null, candidates: [], resolved: 0 }
  }

  const rows = all<Candidate>(
    db,
    'SELECT id, path FROM documents WHERE stem_norm = ? LIMIT 50',
    [casefold(target)],
  )
  const candidates = rows.map((row) => ({ id: Number(row.id), path: row.path }))
  const picked = pickCandidate(sourcePath, candidates)
  const paths = candidates.map((item) => item.path)
  if (picked) return { targetId: Number(picked.id), candidates: paths, resolved: 1 }
  return { targetId: null, candidates: paths, resolved: 0 }
}

export function resolveOutgoingLinks(db: Db, docId: number, sourcePath: string): void {
  const rows = all<{ id: number; target_raw: string }>(
    db,
    'SELECT id, target_raw FROM links WHERE source_doc_id = ?',
    [docId],
  )
  for (const row of rows) {
    const { targetId, candidates, resolved } = resolveTarget(db, sourcePath, row.target_raw)
    run(
      db,
      `UPDATE links SET target_doc_id = ?, resolved = ?, candidates = ? WHERE id = ?`,
      [
        targetId,
        resolved,
        candidates.length > 1 ? JSON.stringify(candidates) : null,
        Number(row.id),
      ],
    )
  }
}

export function resolveAllUnresolved(db: Db): number {
  const rows = all<{
    id: number
    target_raw: string
    source_path: string
    candidates: string | null
  }>(
    db,
    `SELECT l.id, l.target_raw, l.candidates, d.path AS source_path
       FROM links l
       JOIN documents d ON d.id = l.source_doc_id
      WHERE l.resolved = 0`,
  )
  let changed = 0
  for (const row of rows) {
    const { targetId, candidates, resolved } = resolveTarget(db, row.source_path, row.target_raw)
    const candidatesJson = candidates.length > 1 ? JSON.stringify(candidates) : null
    if (resolved === 0 && targetId === null && candidatesJson === row.candidates) continue
    run(
      db,
      `UPDATE links SET target_doc_id = ?, resolved = ?, candidates = ? WHERE id = ?`,
      [targetId, resolved, candidatesJson, Number(row.id)],
    )
    changed += 1
  }
  return changed
}

function filters(tag: string | null, folder: string | null): {
  joins: string
  params: SqlParam[]
  where: string
} {
  let joins = ''
  const clauses: string[] = []
  const params: SqlParam[] = []
  if (tag) {
    joins += ' JOIN doc_tags dt ON dt.doc_id = d.id JOIN tags t ON t.id = dt.tag_id'
    clauses.push('t.name_norm = ?')
    params.push(casefold(tag.replace(/^#+/, '')))
  }
  if (folder) {
    const normalized = folder.replace(/\/+$/, '')
    clauses.push('(d.path = ? OR d.path LIKE ?)')
    params.push(normalized, `${normalized}/%`)
  }
  return { joins, params, where: clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '' }
}

function highlight(text: string, query: string): string {
  const index = text.indexOf(query)
  if (index < 0) return text
  const end = index + query.length
  return `${text.slice(0, index)}<em>${text.slice(index, end)}</em>${text.slice(end)}`
}

export function searchDocuments(
  db: Db,
  query: string,
  options: { limit?: number; offset?: number; tag?: string | null; folder?: string | null } = {},
): Record<string, unknown> {
  const q = query.trim()
  if (!q) return { items: [], total: 0, took_ms: 0 }
  const limit = Math.max(1, Math.min(options.limit ?? 20, 100))
  const offset = Math.max(0, options.offset ?? 0)
  const { joins, params: filterParams, where } = filters(options.tag ?? null, options.folder ?? null)
  const like = `%${q}%`

  if ([...q].length >= 3) {
    const ftsQuery = '"' + q.replace(/"/g, '""') + '"'
    const extra = where ? ' AND ' + where.replace(/^ WHERE /, '') : ''
    const match = ` WHERE docs_fts MATCH ?${extra}`
    const titleRank = `CASE WHEN d.stem LIKE ? THEN 0
                              WHEN d.title LIKE ? THEN 1
                              WHEN d.path LIKE ? THEN 2 ELSE 3 END`
    const sql = `
      SELECT d.id, d.title, d.path, d.note_id,
             snippet(docs_fts, 1, '<em>', '</em>', '…', 12) AS snippet,
             bm25(docs_fts) AS rank,
             ${titleRank} AS title_rank
        FROM docs_fts
        JOIN documents d ON d.id = docs_fts.rowid
        ${joins}
        ${match}
       ORDER BY title_rank, rank
       LIMIT ? OFFSET ?`
    try {
      const rows = all<{
        id: number
        title: string
        path: string
        note_id: string | null
        snippet: string | null
        rank: number
      }>(db, sql, [like, like, like, ftsQuery, ...filterParams, limit, offset])
      const countSql = `
        SELECT COUNT(*) AS total
          FROM docs_fts
          JOIN documents d ON d.id = docs_fts.rowid
          ${joins}
          ${match}`
      const countRow = get<{ total: number }>(db, countSql, [ftsQuery, ...filterParams])
      return {
        items: rows.map((row) => ({
          doc_id: Number(row.id),
          title: row.title,
          path: row.path,
          note_id: row.note_id,
          snippet: row.snippet ?? '',
          score: Math.round(-Number(row.rank) * 10000) / 10000,
        })),
        total: Number(countRow?.total ?? 0),
        took_ms: 0,
      }
    } catch {
      // Fall through to LIKE search when FTS fails.
    }
  }

  const extra = where ? ' AND ' + where.replace(/^ WHERE /, '') : ''
  const match = ` WHERE (d.title LIKE ? OR d.body_text LIKE ?)${extra}`
  const sql = `
    SELECT d.id, d.title, d.path, d.note_id, substr(d.body_text, 1, 200) AS body,
           CASE WHEN d.stem LIKE ? THEN 0
                WHEN d.title LIKE ? THEN 1
                WHEN d.path LIKE ? THEN 2 ELSE 3 END AS title_rank
      FROM documents d
      ${joins}
      ${match}
     ORDER BY title_rank, d.title COLLATE NOCASE
     LIMIT ? OFFSET ?`
  const rows = all<{
    id: number
    title: string
    path: string
    note_id: string | null
    body: string | null
  }>(db, sql, [like, like, like, like, like, ...filterParams, limit, offset])
  const countSql = `SELECT COUNT(*) AS total FROM documents d ${joins} ${match}`
  const total = get<{ total: number }>(db, countSql, [like, like, ...filterParams])
  return {
    items: rows.map((row) => ({
      doc_id: Number(row.id),
      title: row.title,
      path: row.path,
      note_id: row.note_id,
      snippet: highlight(row.body ?? '', q),
      score: 0.0,
    })),
    total: Number(total?.total ?? 0),
    took_ms: 0,
  }
}

export function listTags(db: Db): Array<{ name: string; count: number }> {
  const rows = all<{ name: string; count: number }>(
    db,
    `SELECT t.name, COUNT(dt.doc_id) AS count
       FROM tags t
       JOIN doc_tags dt ON dt.tag_id = t.id
      GROUP BY t.id
      ORDER BY count DESC, t.name COLLATE NOCASE`,
  )
  return rows.map((row) => ({ name: row.name, count: Number(row.count) }))
}

export function documentsForTag(
  db: Db,
  name: string,
  options: { limit?: number; offset?: number } = {},
): Record<string, unknown> {
  const nameNorm = casefold(name.replace(/^#+/, ''))
  const base = `
    FROM documents d
    JOIN doc_tags dt ON dt.doc_id = d.id
    JOIN tags t ON t.id = dt.tag_id
   WHERE t.name_norm = ?`
  const limit = Math.max(1, Math.min(options.limit ?? 20, 100))
  const offset = Math.max(0, options.offset ?? 0)
  const rows = all<{
    id: number
    title: string
    path: string
    note_id: string | null
    snippet: string | null
  }>(
    db,
    `SELECT d.id, d.title, d.path, d.note_id, substr(d.body_text, 1, 200) AS snippet
     ${base}
     ORDER BY d.title COLLATE NOCASE
     LIMIT ? OFFSET ?`,
    [nameNorm, limit, offset],
  )
  const total = get<{ total: number }>(db, `SELECT COUNT(*) AS total ${base}`, [nameNorm])
  return {
    items: rows.map((row) => ({
      doc_id: Number(row.id),
      title: row.title,
      path: row.path,
      note_id: row.note_id,
      snippet: row.snippet ?? '',
    })),
    total: Number(total?.total ?? 0),
  }
}

function documentPayload(db: Db, row: DocumentRow): Record<string, unknown> {
  const docId = Number(row.id)
  const tags = all<{ name: string }>(
    db,
    `SELECT t.name FROM tags t
       JOIN doc_tags dt ON dt.tag_id = t.id
      WHERE dt.doc_id = ?
      ORDER BY t.name COLLATE NOCASE`,
    [docId],
  ).map((item) => item.name)
  const inDegree = get<{ c: number }>(
    db,
    'SELECT COUNT(*) AS c FROM links WHERE target_doc_id = ? AND resolved = 1',
    [docId],
  )
  const outDegree = get<{ c: number }>(
    db,
    'SELECT COUNT(*) AS c FROM links WHERE source_doc_id = ? AND resolved = 1',
    [docId],
  )
  let excerpt = normalizeSpace(row.body_text ?? '')
  const titleText = String(row.title ?? '')
  if (titleText && excerpt.startsWith(titleText)) {
    excerpt = excerpt.slice(titleText.length).replace(/^\s+/, '')
  }
  excerpt = excerpt.replace(/\[[ xX]\]\s*/g, '').replace(/\|+/g, ' ')
  excerpt = normalizeSpace(excerpt).slice(0, 200)
  let warnings: unknown[] = []
  try {
    warnings = JSON.parse(row.parse_warnings || '[]') as unknown[]
  } catch {
    warnings = []
  }
  return {
    id: docId,
    path: row.path,
    stem: row.stem,
    note_id: row.note_id,
    title: row.title,
    excerpt,
    mtime_ns: Number(row.mtime_ns),
    size: Number(row.size),
    tags,
    warnings,
    in_degree: Number(inDegree?.c ?? 0),
    out_degree: Number(outDegree?.c ?? 0),
  }
}

export function getDocument(db: Db, docId: number): Record<string, unknown> | null {
  const row = get<DocumentRow>(db, 'SELECT * FROM documents WHERE id = ?', [docId])
  return row ? documentPayload(db, row) : null
}

export function getDocumentByPath(db: Db, path: string): Record<string, unknown> | null {
  const row = get<DocumentRow>(db, 'SELECT * FROM documents WHERE path = ?', [path])
  return row ? documentPayload(db, row) : null
}

export function getDocumentByNoteId(db: Db, noteId: string): Record<string, unknown> | null {
  const row = get<DocumentRow>(db, 'SELECT * FROM documents WHERE note_id = ?', [noteId])
  return row ? documentPayload(db, row) : null
}

export function listDocumentRefs(db: Db): { items: Array<Record<string, unknown>> } {
  const rows = all<{ note_id: string; path: string; title: string }>(
    db,
    `SELECT note_id, path, title
       FROM documents
      WHERE note_id IS NOT NULL
      ORDER BY title COLLATE NOCASE, path`,
  )
  return {
    items: rows.map((row) => ({ note_id: row.note_id, path: row.path, title: row.title })),
  }
}

export function documentLinks(db: Db, docId: number): Record<string, unknown> {
  const outgoing = all<{
    target_doc_id: number | null
    line: number | null
    resolved: number
    title: string | null
    path: string | null
    note_id: string | null
  }>(
    db,
    `SELECT l.target_doc_id, l.line, l.resolved, d.title, d.path, d.note_id
       FROM links l
       LEFT JOIN documents d ON d.id = l.target_doc_id
      WHERE l.source_doc_id = ?
      ORDER BY l.line`,
    [docId],
  )
  const incoming = all<{
    source_doc_id: number
    line: number | null
    title: string
    path: string
    note_id: string | null
  }>(
    db,
    `SELECT l.source_doc_id, l.line, d.title, d.path, d.note_id
       FROM links l
       JOIN documents d ON d.id = l.source_doc_id
      WHERE l.target_doc_id = ?
      ORDER BY d.title COLLATE NOCASE`,
    [docId],
  )
  const unresolved = all<{
    target_raw: string
    line: number | null
    candidates: string | null
  }>(
    db,
    `SELECT target_raw, line, candidates
       FROM links
      WHERE source_doc_id = ? AND resolved = 0
      ORDER BY line`,
    [docId],
  )
  return {
    doc_id: docId,
    outgoing: outgoing.map((row) => ({
      doc_id: row.target_doc_id === null ? null : Number(row.target_doc_id),
      title: row.title,
      path: row.path,
      note_id: row.note_id,
      line: row.line,
      resolved: Boolean(row.resolved),
    })),
    incoming: incoming.map((row) => ({
      doc_id: Number(row.source_doc_id),
      title: row.title,
      path: row.path,
      note_id: row.note_id,
      line: row.line,
      resolved: true,
    })),
    unresolved: unresolved.map((row) => ({
      target_raw: row.target_raw,
      line: row.line,
      candidates: row.candidates ? JSON.parse(row.candidates) : [],
    })),
  }
}
