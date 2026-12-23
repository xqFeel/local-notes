import type { LinkObject, NodeObject } from 'force-graph'

export type GraphLayout = 'force' | 'cluster' | 'radial'

export interface GraphNode extends NodeObject {
  id: number | string
  title: string
  path: string
  note_id?: string | null
  tags: string[]
  degree: number
  kind: 'doc' | 'unresolved'
  __group?: string
  __color?: string
}

export interface GraphLink extends LinkObject<GraphNode> {
  source: number | string | GraphNode
  target: number | string | GraphNode
  kind: string
  weight: number
  resolved: boolean
  __baseWidth?: number
}

export interface RawGraphLink {
  source: number | string
  target: number | string
  kind: string
  weight: number
  resolved: boolean
}

export interface GraphResponse {
  scope: 'global' | 'local'
  center?: number
  nodes: GraphNode[]
  edges: RawGraphLink[]
  truncated: boolean
  stats: {
    node_count: number
    edge_count: number
    total_matching: number
  }
}

export interface GraphNeighbor {
  node: GraphNode
  direction: 'out' | 'in'
  weight: number
}

export interface GraphGroup {
  name: string
  color: string
  count: number
}

export interface GraphColors {
  bg: string
  node: string
  current: string
  tag: string
  link: string
  label: string
  labelBg: string
  danger: string
  accent: string
  groups: string[]
}

export interface ClusterCenter {
  group: string
  x: number
  y: number
  radius: number
  count: number
}

const FALLBACK_GROUPS = [
  '#2563eb',
  '#0f766e',
  '#7c3aed',
  '#b45309',
  '#be185d',
  '#0369a1',
  '#4d7c0f',
  '#c2410c',
  '#4338ca',
  '#0e7490',
  '#6d28d9',
  '#9f1239',
]

export function endpointId(value: GraphLink['source']): string | number {
  return typeof value === 'object' && value !== null ? (value as GraphNode).id : value
}

export function nodeGroup(node: GraphNode): string {
  if (node.kind === 'unresolved') return '未解析'
  const meaningful = node.tags.find((tag) => tag !== 'AI' && tag !== '工具')
  if (meaningful) return meaningful
  if (node.tags.length > 0) return node.tags[0]
  return '未分类'
}

export function nodeRadius(node: GraphNode): number {
  if (node.kind === 'unresolved') return 4
  return Math.min(15, 3.6 + Math.sqrt(Math.max(0, node.degree)) * 1.1)
}

export function buildAdjacency(
  nodes: GraphNode[],
  edges: RawGraphLink[],
): Map<string | number, GraphNeighbor[]> {
  const byId = new Map<string | number, GraphNode>()
  for (const node of nodes) byId.set(node.id, node)
  const adjacency = new Map<string | number, GraphNeighbor[]>()
  const push = (id: string | number, neighbor: GraphNeighbor) => {
    const list = adjacency.get(id) ?? []
    list.push(neighbor)
    adjacency.set(id, list)
  }
  for (const edge of edges) {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    if (source && target) {
      push(source.id, { node: target, direction: 'out', weight: edge.weight })
      push(target.id, { node: source, direction: 'in', weight: edge.weight })
    }
  }
  for (const list of adjacency.values()) {
    list.sort(
      (left, right) =>
        right.weight - left.weight ||
        left.node.title.localeCompare(right.node.title, 'zh-CN'),
    )
  }
  return adjacency
}

export function neighborIdSet(
  adjacency: Map<string | number, GraphNeighbor[]>,
  id: string | number | null,
): Set<string | number> {
  const result = new Set<string | number>()
  if (id === null) return result
  result.add(id)
  for (const neighbor of adjacency.get(id) ?? []) result.add(neighbor.node.id)
  return result
}

export function readGraphColors(host: Element | null): GraphColors {
  const style = getComputedStyle(host ?? document.documentElement)
  const read = (name: string, fallback: string) =>
    style.getPropertyValue(name).trim() || fallback
  const groups = FALLBACK_GROUPS.map((fallback, index) =>
    read(`--graph-group-${index + 1}`, fallback),
  )
  return {
    bg: read('--graph-bg', '#f3f6fa'),
    node: read('--graph-node', '#8195ad'),
    current: read('--graph-node-current', '#1d4ed8'),
    tag: read('--graph-node-tag', '#1a4fc4'),
    link: read('--graph-link', '#c7d4e3'),
    label: read('--graph-label', '#172333'),
    labelBg: read('--graph-label-bg', 'rgba(251, 252, 254, 0.88)'),
    danger: read('--danger', '#b42318'),
    accent: read('--accent', '#1d4ed8'),
    groups,
  }
}

const ALPHA_CACHE_MAX = 512
const alphaCache = new Map<string, string>()

export function withAlpha(color: string, alpha: number): string {
  const value = color.trim()
  const cacheKey = `${value}|${alpha}`
  const cached = alphaCache.get(cacheKey)
  if (cached !== undefined) return cached
  let result = value
  if (value.startsWith('#')) {
    let hex = value.slice(1)
    if (hex.length === 3) {
      hex = hex
        .split('')
        .map((char) => char + char)
        .join('')
    }
    if (hex.length >= 6) {
      const r = Number.parseInt(hex.slice(0, 2), 16)
      const g = Number.parseInt(hex.slice(2, 4), 16)
      const b = Number.parseInt(hex.slice(4, 6), 16)
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        result = `rgba(${r}, ${g}, ${b}, ${alpha})`
      }
    }
  } else {
    const rgb = /^rgba?\(([^)]+)\)$/i.exec(value)
    if (rgb) {
      const parts = rgb[1].split(/[,\s/]+/).filter(Boolean).map(Number)
      if (parts.length >= 3 && parts.slice(0, 3).every((part) => !Number.isNaN(part))) {
        result = `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${alpha})`
      }
    }
  }
  if (alphaCache.size >= ALPHA_CACHE_MAX) {
    const oldest = alphaCache.keys().next().value
    if (oldest !== undefined) alphaCache.delete(oldest)
  }
  alphaCache.set(cacheKey, result)
  return result
}

export function groupNodes(nodes: GraphNode[]): Map<string, GraphNode[]> {
  const result = new Map<string, GraphNode[]>()
  for (const node of nodes) {
    const group = node.__group ?? nodeGroup(node)
    const list = result.get(group) ?? []
    list.push(node)
    result.set(group, list)
  }
  return result
}

export function orderedGroupNames(groups: Map<string, GraphNode[]>): string[] {
  return [...groups.keys()].sort((left, right) => {
    if (left === '未解析') return 1
    if (right === '未解析') return -1
    if (left === '未分类') return 1
    if (right === '未分类') return -1
    return left.localeCompare(right, 'zh-CN')
  })
}

export function groupColorMap(
  nodes: GraphNode[],
  palette: string[],
): { groups: GraphGroup[]; colors: Map<string, string> } {
  const grouped = groupNodes(nodes)
  const names = orderedGroupNames(grouped)
  const colors = new Map<string, string>()
  const groups: GraphGroup[] = []
  names.forEach((name, index) => {
    const color =
      name === '未解析' ? '#b42318' : palette[index % palette.length] ?? FALLBACK_GROUPS[index % FALLBACK_GROUPS.length]
    colors.set(name, color)
    groups.push({ name, color, count: grouped.get(name)?.length ?? 0 })
  })
  return { groups, colors }
}

function spiralPosition(
  index: number,
  spacing: number,
  phase: number,
): { x: number; y: number; radius: number } {
  const radius = spacing * Math.sqrt(index + 0.35) * 0.9
  const angle = index * 2.399963 + phase
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, radius }
}

export function computeClusterLayout(nodes: GraphNode[]): ClusterCenter[] {
  const grouped = groupNodes(nodes)
  const names = orderedGroupNames(grouped)
  if (names.length === 0) return []
  const maxCount = Math.max(1, ...[...grouped.values()].map((list) => list.length))
  const cell = Math.max(200, Math.sqrt(maxCount) * 90)
  const cols = Math.ceil(Math.sqrt(names.length))
  const rows = Math.ceil(names.length / cols)
  const centers: ClusterCenter[] = []
  names.forEach((name, groupIndex) => {
    const list = grouped.get(name) ?? []
    const col = groupIndex % cols
    const row = Math.floor(groupIndex / cols)
    const cx = (col - (cols - 1) / 2) * cell
    const cy = (row - (rows - 1) / 2) * cell
    const spacing = Math.max(22, Math.min(34, cell / Math.max(3.5, Math.sqrt(list.length) * 3.1)))
    list.forEach((node, index) => {
      const point = spiralPosition(index, spacing, groupIndex * 0.7)
      node.x = cx + point.x
      node.y = cy + point.y
      node.fx = node.x
      node.fy = node.y
    })
    const radius = spacing * Math.sqrt(Math.max(1, list.length)) + 14
    centers.push({ group: name, x: cx, y: cy, radius, count: list.length })
  })
  return centers
}

export function seedForceLayout(nodes: GraphNode[]): void {
  const grouped = groupNodes(nodes)
  const names = orderedGroupNames(grouped)
  if (names.length === 0) return
  const maxCount = Math.max(1, ...[...grouped.values()].map((list) => list.length))
  const cell = Math.max(260, Math.sqrt(maxCount) * 118)
  const cols = Math.ceil(Math.sqrt(names.length))
  const rows = Math.ceil(names.length / cols)
  names.forEach((name, groupIndex) => {
    const list = grouped.get(name) ?? []
    const col = groupIndex % cols
    const row = Math.floor(groupIndex / cols)
    const cx = (col - (cols - 1) / 2) * cell
    const cy = (row - (rows - 1) / 2) * cell
    const spacing = 34
    list.forEach((node, index) => {
      const point = spiralPosition(index, spacing, groupIndex * 0.7)
      node.x = cx + point.x
      node.y = cy + point.y
      node.fx = undefined
      node.fy = undefined
      node.vx = 0
      node.vy = 0
    })
  })
}

export function computeRadialLayout(
  nodes: GraphNode[],
  centerId: string | number | null,
): void {
  if (nodes.length === 0) return
  const sorted = [...nodes].sort((left, right) => {
    if (left.id === centerId) return -1
    if (right.id === centerId) return 1
    return right.degree - left.degree || left.title.localeCompare(right.title, 'zh-CN')
  })
  // Center node at the origin, then fill rings with capacity derived from
  // each ring's circumference so large graphs keep spreading outward.
  const place = (node: GraphNode, radius: number, angle: number) => {
    node.x = Math.cos(angle) * radius
    node.y = Math.sin(angle) * radius
    node.fx = node.x
    node.fy = node.y
  }
  const center = sorted[0]
  place(center, 0, 0)
  let cursor = 1
  let ring = 1
  const ringStep = 105
  const nodeSpacing = 72
  while (cursor < sorted.length) {
    const radius = 90 + (ring - 1) * ringStep
    const capacity = Math.max(6, Math.floor((Math.PI * 2 * radius) / nodeSpacing))
    const count = Math.min(capacity, sorted.length - cursor)
    for (let i = 0; i < count; i += 1) {
      const node = sorted[cursor + i]
      const angle = (i / count) * Math.PI * 2 + ring * 0.35
      place(node, radius, angle)
    }
    cursor += count
    ring += 1
  }
}
