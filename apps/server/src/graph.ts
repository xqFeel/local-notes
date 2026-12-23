import { all, type Db, type SqlParam } from './index/db'
import { casefold } from './vault/parser'

const MAX_GHOST_NODES = 500
const MAX_GRAPH_EDGES = 20_000
const MAX_UNRESOLVED_ROWS = 5_000

function placeholders(count: number): string {
  return new Array(count).fill('?').join(',')
}

/** Degree for every document in one pass over resolved links. */
function allDegrees(db: Db): Map<number, number> {
  const result = new Map<number, number>()
  const rows = all<{ id: number; c: number }>(
    db,
    `SELECT id, SUM(c) AS c FROM (
       SELECT source_doc_id AS id, COUNT(*) AS c
         FROM links
        WHERE resolved = 1
        GROUP BY source_doc_id
       UNION ALL
       SELECT target_doc_id AS id, COUNT(*) AS c
         FROM links
        WHERE resolved = 1 AND target_doc_id IS NOT NULL
        GROUP BY target_doc_id
     ) GROUP BY id`,
  )
  for (const row of rows) result.set(Number(row.id), Number(row.c))
  return result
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

function nodesFor(
  db: Db,
  ids: number[],
  degreeMap?: Map<number, number>,
): Map<number, Record<string, unknown>> {
  const result = new Map<number, Record<string, unknown>>()
  if (ids.length === 0) return result
  const degreeMapResolved = degreeMap ?? degrees(db, ids)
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
      degree: degreeMapResolved.get(id) ?? 0,
      kind: 'doc',
    })
  }
  return result
}

function edgesFor(
  db: Db,
  ids: number[],
  sourceIds: number[] = ids,
): { edges: Array<Record<string, unknown>>; truncated: boolean } {
  if (ids.length < 2 || sourceIds.length === 0) return { edges: [], truncated: false }
  const sourcePlaceholders = placeholders(sourceIds.length)
  const targetPlaceholders = placeholders(ids.length)
  const rows = all<{ source: number; target: number; weight: number }>(
    db,
    `SELECT source_doc_id AS source, target_doc_id AS target, COUNT(*) AS weight
       FROM links
      WHERE resolved = 1 AND target_doc_id IS NOT NULL
        AND source_doc_id IN (${sourcePlaceholders}) AND target_doc_id IN (${targetPlaceholders})
      GROUP BY source_doc_id, target_doc_id
      LIMIT ?`,
    [...sourceIds, ...ids, MAX_GRAPH_EDGES + 1],
  )
  const truncated = rows.length > MAX_GRAPH_EDGES
  return {
    edges: rows.slice(0, MAX_GRAPH_EDGES).map((row) => ({
      source: Number(row.source),
      target: Number(row.target),
      kind: 'markdown',
      weight: Number(row.weight),
      resolved: true,
    })),
    truncated,
  }
}

function unresolvedFor(
  db: Db,
  ids: number[],
): {
  nodes: Array<Record<string, unknown>>
  edges: Array<Record<string, unknown>>
  truncated: boolean
} {
  if (ids.length === 0) return { nodes: [], edges: [], truncated: false }
  const rows = all<{ id: number; source_doc_id: number; target_raw: string }>(
    db,
    `SELECT id, source_doc_id, target_raw
       FROM links
      WHERE resolved = 0 AND source_doc_id IN (${placeholders(ids.length)})
      ORDER BY source_doc_id, target_raw, id
      LIMIT ?`,
    [...ids, MAX_UNRESOLVED_ROWS + 1],
  )
  let truncated = rows.length > MAX_UNRESOLVED_ROWS
  const nodesByKey = new Map<string, Record<string, unknown>>()
  const edgesByKey = new Map<string, Record<string, unknown>>()
  for (const row of rows.slice(0, MAX_UNRESOLVED_ROWS)) {
    const key = casefold(row.target_raw.trim()) || row.target_raw
    let ghost = nodesByKey.get(key)
    if (!ghost) {
      if (nodesByKey.size >= MAX_GHOST_NODES) {
        truncated = true
        continue
      }
      if (edgesByKey.size >= MAX_GRAPH_EDGES) {
        truncated = true
        continue
      }
      ghost = {
        id: `unresolved:${key}`,
        title: row.target_raw,
        path: '',
        note_id: null,
        tags: [],
        degree: 0,
        kind: 'unresolved',
      }
      nodesByKey.set(key, ghost)
    }
    const source = Number(row.source_doc_id)
    const edgeKey = `${source}\u0000${key}`
    const edge = edgesByKey.get(edgeKey)
    if (edge) {
      edge.weight = Number(edge.weight) + 1
    } else if (edgesByKey.size < MAX_GRAPH_EDGES) {
      edgesByKey.set(edgeKey, {
        source,
        target: ghost.id,
        kind: 'markdown',
        weight: 1,
        resolved: false,
      })
      ghost.degree = Number(ghost.degree) + 1
    } else {
      truncated = true
      continue
    }
    if (edge) ghost.degree = Number(ghost.degree) + 1
  }
  return { nodes: [...nodesByKey.values()], edges: [...edgesByKey.values()], truncated }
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
  const expandedSources = new Set<number>()
  let truncated = false
  let level = 0

  while (frontier.size > 0) {
    if (depth > 0 && level >= depth) break
    level += 1
    const values = [...frontier]
    for (const id of values) expandedSources.add(id)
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
  const edgesResult = edgesFor(db, visitedIds, [...expandedSources])
  const edges = edgesResult.edges.filter((edge) =>
    traversed.has(`${edge.source}:${edge.target}`),
  )
  truncated = truncated || edgesResult.truncated

  if (options.includeUnresolved) {
    const ghost = unresolvedFor(db, visitedIds)
    nodes.push(...ghost.nodes)
    edges.push(...ghost.edges)
    truncated = truncated || ghost.truncated
  }
  if (edges.length > MAX_GRAPH_EDGES) {
    edges.length = MAX_GRAPH_EDGES
    truncated = true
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

  const candidates = all<{ id: number; title: string; path: string; note_id: string | null }>(
    db,
    `SELECT d.id, d.title, d.path, d.note_id
       FROM documents d
       ${joins}
       ${where}
      ORDER BY d.title COLLATE NOCASE`,
    params,
  )
  const total = candidates.length
  const degreeMap = allDegrees(db)
  // Stable sort preserves the SQL title order for equal degrees.
  candidates.sort(
    (left, right) =>
      (degreeMap.get(Number(right.id)) ?? 0) - (degreeMap.get(Number(left.id)) ?? 0),
  )
  const selected = candidates.slice(0, limit)
  const ids = selected.map((row) => Number(row.id))
  const nodeMap = nodesFor(db, ids, degreeMap)
  const nodes = ids.map((id) => nodeMap.get(id)).filter(Boolean) as Array<Record<string, unknown>>
  const edgesResult = edgesFor(db, ids)
  const edges = edgesResult.edges
  let truncated = total > ids.length || edgesResult.truncated

  if (options.includeUnresolved) {
    const ghost = unresolvedFor(db, ids)
    nodes.push(...ghost.nodes)
    edges.push(...ghost.edges)
    truncated = truncated || ghost.truncated
  }
  if (edges.length > MAX_GRAPH_EDGES) {
    edges.length = MAX_GRAPH_EDGES
    truncated = true
  }

  return {
    scope: 'global',
    nodes,
    edges,
    truncated,
    stats: {
      node_count: nodes.length,
      edge_count: edges.length,
      total_matching: total,
    },
  }
}
