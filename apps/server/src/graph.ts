import { all, type Db, type SqlParam } from './index/db'
import { casefold } from './vault/parser'

function placeholders(count: number): string {
  return new Array(count).fill('?').join(',')
}

function degrees(db: Db, ids: number[]): Map<number, number> {
  const result = new Map<number, number>()
  if (ids.length === 0) return result
  const ph = placeholders(ids.length)
  for (const row of all<{ id: number; c: number }>(
    db,
    `SELECT source_doc_id AS id, COUNT(*) AS c
       FROM links
      WHERE resolved = 1 AND source_doc_id IN (${ph})
      GROUP BY source_doc_id`,
    ids,
  )) {
    result.set(Number(row.id), (result.get(Number(row.id)) ?? 0) + Number(row.c))
  }
  for (const row of all<{ id: number; c: number }>(
    db,
    `SELECT target_doc_id AS id, COUNT(*) AS c
       FROM links
      WHERE resolved = 1 AND target_doc_id IN (${ph})
      GROUP BY target_doc_id`,
    ids,
  )) {
    result.set(Number(row.id), (result.get(Number(row.id)) ?? 0) + Number(row.c))
  }
  return result
}

function tagsFor(db: Db, ids: number[]): Map<number, string[]> {
  const result = new Map<number, string[]>()
  if (ids.length === 0) return result
  const rows = all<{ doc_id: number; name: string }>(
    db,
    `SELECT dt.doc_id, t.name
       FROM doc_tags dt
       JOIN tags t ON t.id = dt.tag_id
      WHERE dt.doc_id IN (${placeholders(ids.length)})
      ORDER BY t.name COLLATE NOCASE`,
    ids,
  )
  for (const row of rows) {
    const key = Number(row.doc_id)
    const list = result.get(key) ?? []
    list.push(row.name)
    result.set(key, list)
  }
  return result
}

function nodesFor(db: Db, ids: number[]): Map<number, Record<string, unknown>> {
  const result = new Map<number, Record<string, unknown>>()
  if (ids.length === 0) return result
  const degreeMap = degrees(db, ids)
  const tagMap = tagsFor(db, ids)
  const rows = all<{ id: number; title: string; path: string; note_id: string | null }>(
    db,
    `SELECT id, title, path, note_id FROM documents WHERE id IN (${placeholders(ids.length)})`,
    ids,
  )
  for (const row of rows) {
    const id = Number(row.id)
    result.set(id, {
      id,
      title: row.title,
      path: row.path,
      note_id: row.note_id,
      tags: tagMap.get(id) ?? [],
      degree: degreeMap.get(id) ?? 0,
      kind: 'doc',
    })
  }
  return result
}

function edgesFor(db: Db, ids: number[]): Array<Record<string, unknown>> {
  if (ids.length < 2) return []
  const ph = placeholders(ids.length)
  const rows = all<{ source: number; target: number; weight: number }>(
    db,
    `SELECT source_doc_id AS source, target_doc_id AS target, COUNT(*) AS weight
       FROM links
      WHERE resolved = 1 AND target_doc_id IS NOT NULL
        AND source_doc_id IN (${ph}) AND target_doc_id IN (${ph})
      GROUP BY source_doc_id, target_doc_id`,
    [...ids, ...ids],
  )
  return rows.map((row) => ({
    source: Number(row.source),
    target: Number(row.target),
    kind: 'markdown',
    weight: Number(row.weight),
    resolved: true,
  }))
}

function unresolvedFor(
  db: Db,
  ids: number[],
): { nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> } {
  if (ids.length === 0) return { nodes: [], edges: [] }
  const rows = all<{ id: number; source_doc_id: number; target_raw: string }>(
    db,
    `SELECT id, source_doc_id, target_raw
       FROM links
      WHERE resolved = 0 AND source_doc_id IN (${placeholders(ids.length)})`,
    ids,
  )
  const nodes: Array<Record<string, unknown>> = []
  const edges: Array<Record<string, unknown>> = []
  for (const row of rows) {
    const ghostId = `unresolved:${row.id}`
    nodes.push({
      id: ghostId,
      title: row.target_raw,
      path: '',
      note_id: null,
      tags: [],
      degree: 1,
      kind: 'unresolved',
    })
    edges.push({
      source: Number(row.source_doc_id),
      target: ghostId,
      kind: 'markdown',
      weight: 1,
      resolved: false,
    })
  }
  return { nodes, edges }
}

export function localGraph(
  db: Db,
  centerId: number,
  options: { depth?: number; limit?: number; includeUnresolved?: boolean } = {},
): Record<string, unknown> | null {
  const center = all(db, 'SELECT id FROM documents WHERE id = ?', [centerId])
  if (center.length === 0) return null
  const depth = Math.max(0, Math.min(options.depth ?? 1, 50))
  const limit = Math.max(1, Math.min(options.limit ?? 2000, 5000))

  const visited = new Set<number>([centerId])
  let frontier = new Set<number>([centerId])
  const traversed = new Set<string>()
  let truncated = false
  let level = 0

  while (frontier.size > 0) {
    if (depth > 0 && level >= depth) break
    level += 1
    const values = [...frontier]
    const neighbors = new Set<number>()
    const rows = all<{ source_doc_id: number; target_doc_id: number }>(
      db,
      `SELECT source_doc_id, target_doc_id
         FROM links
        WHERE resolved = 1 AND target_doc_id IS NOT NULL
          AND source_doc_id IN (${placeholders(values.length)})`,
      values,
    )
    for (const row of rows) {
      const source = Number(row.source_doc_id)
      const target = Number(row.target_doc_id)
      neighbors.add(target)
      traversed.add(`${source}:${target}`)
    }
    for (const id of visited) neighbors.delete(id)
    const remaining = limit - visited.size
    if (neighbors.size > remaining) {
      const sorted = [...neighbors].sort((a, b) => a - b).slice(0, Math.max(0, remaining))
      frontier = new Set(sorted)
      truncated = true
    } else {
      frontier = neighbors
    }
    for (const id of frontier) visited.add(id)
  }

  const visitedIds = [...visited]
  const nodeMap = nodesFor(db, visitedIds)
  const nodes = [...nodeMap.values()].sort(
    (a, b) => Number(b.degree) - Number(a.degree) || Number(a.id) - Number(b.id),
  )
  const edges = edgesFor(db, visitedIds).filter((edge) =>
    traversed.has(`${edge.source}:${edge.target}`),
  )

  if (options.includeUnresolved) {
    const ghost = unresolvedFor(db, visitedIds)
    nodes.push(...ghost.nodes)
    edges.push(...ghost.edges)
  }

  return {
    scope: 'local',
    center: centerId,
    nodes,
    edges,
    truncated,
    stats: {
      node_count: nodes.length,
      edge_count: edges.length,
      total_matching: visited.size,
    },
  }
}

export function globalGraph(
  db: Db,
  options: {
    limit?: number
    tag?: string | null
    folder?: string | null
    query?: string | null
    includeUnresolved?: boolean
  } = {},
): Record<string, unknown> {
  const limit = Math.max(1, Math.min(options.limit ?? 2000, 5000))
  let joins = ''
  const clauses: string[] = []
  const params: SqlParam[] = []

  if (options.tag) {
    joins += ' JOIN doc_tags dt ON dt.doc_id = d.id JOIN tags t ON t.id = dt.tag_id'
    clauses.push('t.name_norm = ?')
    params.push(casefold(options.tag.replace(/^#+/, '')))
  }
  if (options.folder) {
    const normalized = options.folder.replace(/\/+$/, '')
    clauses.push('(d.path = ? OR d.path LIKE ?)')
    params.push(normalized, `${normalized}/%`)
  }
  if (options.query) {
    clauses.push('(d.title LIKE ? OR d.path LIKE ?)')
    const like = `%${options.query}%`
    params.push(like, like)
  }
  const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''

  const totalRow = all<{ c: number }>(
    db,
    `SELECT COUNT(*) AS c FROM documents d ${joins} ${where}`,
    params,
  )[0]
  const total = Number(totalRow?.c ?? 0)
  const rows = all<{ id: number }>(
    db,
    `SELECT d.id, d.title, d.path, d.note_id,
            (SELECT COUNT(*)
               FROM links l
              WHERE l.resolved = 1
                AND (l.source_doc_id = d.id OR l.target_doc_id = d.id)) AS degree
       FROM documents d
       ${joins}
       ${where}
      ORDER BY degree DESC, d.title COLLATE NOCASE
      LIMIT ?`,
    [...params, limit],
  )
  const ids = rows.map((row) => Number(row.id))
  const nodeMap = nodesFor(db, ids)
  const nodes = ids.map((id) => nodeMap.get(id)).filter(Boolean) as Array<Record<string, unknown>>
  const edges = edgesFor(db, ids)

  if (options.includeUnresolved) {
    const ghost = unresolvedFor(db, ids)
    nodes.push(...ghost.nodes)
    edges.push(...ghost.edges)
  }

  return {
    scope: 'global',
    nodes,
    edges,
    truncated: total > ids.length,
    stats: {
      node_count: nodes.length,
      edge_count: edges.length,
      total_matching: total,
    },
  }
}
