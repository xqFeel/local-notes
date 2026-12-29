import type { ActivityEdgeType } from '@/modules/activity'
import {
  clampNodeSize,
  clampNodeToGrid,
  clampNumber,
  clampWaypoint,
  findFreeNodePosition,
  resolveFrameMove,
  worldBounds,
  type Vec3,
} from './geometry'
import {
  createLayout2DTransform,
  derive3DFrameFrom2D,
  derive3DNodeFrom2D,
  extractBase2D,
  infer3DEdgeFaces,
  normalizeSpace3DEdge,
  normalizeSpace3DFrame,
  normalizeSpace3DNode,
} from './flow3dMapping'
import {
  DEFAULT_FLOW3D_GRID,
  DEFAULT_NODE_OPACITY,
  MAX_NODE_OPACITY,
  MIN_NODE_OPACITY,
  defaultNodeSize,
  isFlow3DFace,
  isFlow3DEdgeShape,
  type Flow3DDocument,
  type Flow3DEdge,
  type Flow3DFrame,
  type Flow3DGrid,
  type Flow3DNode,
  type Flow3DPort,
} from './types'

const EDGE_TYPES: ActivityEdgeType[] = ['flow', 'yes', 'no', 'error', 'async', 'response']
const NODE_THEME_IDS = new Set(['blue', 'cyan', 'violet', 'green', 'amber', 'rose', 'slate'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function positiveOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function sanitizeGrid(raw: unknown): Flow3DGrid {
  if (!isRecord(raw)) {
    return {
      ...DEFAULT_FLOW3D_GRID,
      max: [...DEFAULT_FLOW3D_GRID.max] as [number, number, number],
    }
  }
  const unit = clampNumber(numberOr(raw.unit, DEFAULT_FLOW3D_GRID.unit), 0.25, 10)
  const maxRaw = Array.isArray(raw.max) ? raw.max : DEFAULT_FLOW3D_GRID.max
  let max = [0, 1, 2].map((index) =>
    clampNumber(positiveOr(maxRaw[index], DEFAULT_FLOW3D_GRID.max[index]!), 4, 200),
  ) as [number, number, number]
  // Older files used the 24x12x24 default; upgrade to the larger world box.
  if (max[0] === 24 && max[1] === 12 && max[2] === 24) {
    max = [...DEFAULT_FLOW3D_GRID.max] as [number, number, number]
  }
  return { unit, max }
}

function sanitizePorts(raw: unknown): Flow3DPort[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const ports: Flow3DPort[] = []
  for (const item of raw) {
    if (!isRecord(item) || !isFlow3DFace(item.face)) continue
    const direction =
      item.direction === 'in' || item.direction === 'out' || item.direction === 'inout'
        ? item.direction
        : 'inout'
    const dataType =
      typeof item.dataType === 'string' && item.dataType.trim()
        ? item.dataType.trim()
        : 'default'
    ports.push({ face: item.face, direction, dataType })
  }
  return ports.length ? ports : undefined
}

function maxSuffix(ids: Iterable<string>): number {
  let max = 0
  for (const id of ids) {
    const match = /(\d+)$/.exec(id)
    if (!match) continue
    const value = Number(match[1])
    if (Number.isFinite(value) && value > max) max = value
  }
  return max
}

export interface SanitizeResult {
  document: Flow3DDocument
  repaired: boolean
}

export function sanitizeFlow3D(raw: Record<string, unknown>): SanitizeResult {
  let repaired = false
  const grid = sanitizeGrid(raw.grid)
  if (!isRecord(raw.grid)) repaired = true

  const rawFrames = Array.isArray(raw.frames) ? raw.frames : []
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : []
  const rawEdges = Array.isArray(raw.edges) ? raw.edges : []
  const transform = createLayout2DTransform(rawFrames, rawNodes, grid)

  const rawFrameById = new Map<string, Record<string, unknown>>()
  for (const item of rawFrames) {
    if (isRecord(item) && typeof item.id === 'string' && item.id) {
      rawFrameById.set(item.id, item)
    }
  }

  const frameIds = new Set<string>()
  const frames: Flow3DFrame[] = []
  rawFrames.forEach((item, index) => {
    if (!isRecord(item)) {
      repaired = true
      return
    }
    const id = typeof item.id === 'string' && item.id ? item.id : `frame-${index + 1}`
    if (frameIds.has(id)) {
      repaired = true
      return
    }
    frameIds.add(id)
    const base = extractBase2D(item)
    const stored = normalizeSpace3DFrame(item)
    const space = stored ?? derive3DFrameFrom2D(item, transform, grid)
    if (!stored) repaired = true
    const width = clampNumber(space.size[0], 2, grid.max[0] - 0.5)
    const height = clampNumber(space.size[1], 2, grid.max[1] - 0.5)
    const depth = clampNumber(space.size[2], 2, grid.max[2] - 0.5)
    const bounds = worldBounds(grid)
    const x = clampNumber(space.position[0], bounds.min[0] + width / 2, bounds.max[0] - width / 2)
    const y = clampNumber(space.position[1], bounds.min[1] + height / 2, bounds.max[1] - height / 2)
    const z = clampNumber(space.position[2], bounds.min[2] + depth / 2, bounds.max[2] - depth / 2)
    if (
      width !== space.size[0] ||
      height !== space.size[1] ||
      depth !== space.size[2] ||
      x !== space.position[0] ||
      y !== space.position[1] ||
      z !== space.position[2]
    ) {
      repaired = true
    }
    frames.push({
      ...(item as unknown as Flow3DFrame),
      _base: base,
      id,
      title: typeof item.title === 'string' ? item.title : 'Frame',
      description: typeof item.description === 'string' ? item.description : '',
      x,
      y,
      z,
      width,
      height,
      depth,
    })
  })

  const nodeIds = new Set<string>()
  const nodes: Flow3DNode[] = []
  rawNodes.forEach((item, index) => {
    if (!isRecord(item)) {
      repaired = true
      return
    }
    const id = typeof item.id === 'string' && item.id ? item.id : `node-${index + 1}`
    if (nodeIds.has(id)) {
      repaired = true
      return
    }
    nodeIds.add(id)
    const base = extractBase2D(item)
    const derived = derive3DNodeFrom2D(item, transform, grid, rawFrameById)
    const stored = normalizeSpace3DNode(item)
    if (!stored) repaired = true
    if (isRecord(item.space3d) && item.space3d.primitive !== undefined) {
      // Migrate legacy `space3d.primitive` to the unified top-level `shape`.
      repaired = true
    }
    const primitive = stored?.primitive ?? derived.primitive
    const size: Vec3 = stored ? stored.size : derived.size
    const [width, height, depth] = clampNodeSize(primitive, size, grid)
    const position: Vec3 = stored ? stored.position : derived.position
    const parentId =
      typeof item.parentId === 'string' && frameIds.has(item.parentId)
        ? item.parentId
        : undefined
    const theme =
      typeof item.theme === 'string' && NODE_THEME_IDS.has(item.theme)
        ? item.theme
        : derived.theme
    const ports = sanitizePorts(stored?.ports ?? item.ports)
    const opacity = clampNumber(
      stored?.opacity ?? derived.opacity ?? DEFAULT_NODE_OPACITY,
      MIN_NODE_OPACITY,
      MAX_NODE_OPACITY,
    )
    const defaults = defaultNodeSize(primitive)
    const node: Flow3DNode = {
      ...(item as unknown as Flow3DNode),
      _base: base,
      id,
      kind: typeof item.kind === 'string' ? (item.kind as Flow3DNode['kind']) : 'action',
      label: typeof item.label === 'string' && item.label ? item.label : `节点 ${index + 1}`,
      x: position[0],
      y: stored ? position[1] : height / 2,
      z: position[2],
      width: width || defaults[0],
      height: height || defaults[1],
      depth: depth || defaults[2],
      primitive,
      opacity,
      theme,
      parentId,
      ...(ports ? { ports } : {}),
    }
    const clamped = clampNodeToGrid(node, grid)
    if (
      clamped.x !== node.x ||
      clamped.y !== node.y ||
      clamped.z !== node.z ||
      clamped.width !== node.width ||
      clamped.height !== node.height ||
      clamped.depth !== node.depth
    ) {
      repaired = true
    }
    nodes.push(clamped)
  })

  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]!
    const previous = nodes.slice(0, index)
    const current: Vec3 = [node.x, node.y, node.z]
    const resolved = findFreeNodePosition(node, current, previous, grid)
    if (resolved[0] !== node.x || resolved[1] !== node.y || resolved[2] !== node.z) {
      nodes[index] = { ...node, x: resolved[0], y: resolved[1], z: resolved[2] }
      repaired = true
    }
  }

  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index]!
    const previous = frames.slice(0, index)
    const proposed: Vec3 = [frame.x, frame.y, frame.z]
    const resolved = resolveFrameMove(frame, proposed, previous, [], grid)
    if (resolved[0] !== frame.x || resolved[1] !== frame.y || resolved[2] !== frame.z) {
      frames[index] = { ...frame, x: resolved[0], y: resolved[1], z: resolved[2] }
      repaired = true
    }
  }

  const nodeMap = new Map(nodes.map((node) => [node.id, node]))
  const edgeIds = new Set<string>()
  const edges: Flow3DEdge[] = []
  rawEdges.forEach((item, index) => {
    if (!isRecord(item)) {
      repaired = true
      return
    }
    const id = typeof item.id === 'string' && item.id ? item.id : `edge-${index + 1}`
    if (edgeIds.has(id)) {
      repaired = true
      return
    }
    const source = typeof item.source === 'string' ? item.source : ''
    const target = typeof item.target === 'string' ? item.target : ''
    if (!nodeIds.has(source) || !nodeIds.has(target) || source === target) {
      repaired = true
      return
    }
    edgeIds.add(id)
    const base = extractBase2D(item)
    const stored = normalizeSpace3DEdge(item)
    if (!stored) repaired = true
    const inferred = infer3DEdgeFaces(
      nodeMap.get(source),
      nodeMap.get(target),
      item.sourceHandle,
      item.targetHandle,
    )
    const sourceHandle = stored?.sourceHandle ?? inferred.sourceHandle
    const targetHandle = stored?.targetHandle ?? inferred.targetHandle
    const edgeShape = stored?.edgeShape ?? (isFlow3DEdgeShape(item.edgeShape) ? item.edgeShape : 'line')
    const type = EDGE_TYPES.includes(item.type as ActivityEdgeType)
      ? (item.type as ActivityEdgeType)
      : 'flow'
    const edge: Flow3DEdge = {
      ...(item as unknown as Flow3DEdge),
      _base: base,
      id,
      source,
      target,
      sourceHandle,
      targetHandle,
      type,
      edgeShape,
    }
    const rawWaypoints = stored?.waypoints ?? item.waypoints
    if (edgeShape === 'pipe' && Array.isArray(rawWaypoints)) {
      const waypoints: Vec3[] = []
      for (const point of rawWaypoints) {
        if (
          Array.isArray(point) &&
          point.length === 3 &&
          point.every((value) => typeof value === 'number' && Number.isFinite(value))
        ) {
          waypoints.push(
            clampWaypoint([point[0], point[1], point[2]] as Vec3, edge, nodes, grid),
          )
          if (waypoints.length >= 12) break
        }
      }
      if (waypoints.length) edge.waypoints = waypoints
      else delete edge.waypoints
    } else {
      delete edge.waypoints
    }
    edges.push(edge)
  })

  const pairKeys = new Set<string>()
  const dedupedEdges = edges.filter((edge) => {
    const key = `${edge.source}:${edge.sourceHandle}->${edge.target}:${edge.targetHandle}`
    if (pairKeys.has(key)) {
      repaired = true
      return false
    }
    pairKeys.add(key)
    return true
  })

  const sequences = [
    numberOr(raw.sequence, 0),
    maxSuffix(frameIds),
    maxSuffix(nodeIds),
    maxSuffix(edgeIds),
  ]
  const sequence = Math.max(...sequences.map((value) => Math.max(0, Math.round(value))))

  const document: Flow3DDocument = {
    ...raw,
    kind: typeof raw.kind === 'string' ? raw.kind : 'local-notes.flow',
    schemaVersion: numberOr(raw.schemaVersion, 1),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    sequence,
    dimension: '3d',
    grid,
    frames,
    nodes,
    edges: dedupedEdges,
  }

  return { document, repaired }
}
