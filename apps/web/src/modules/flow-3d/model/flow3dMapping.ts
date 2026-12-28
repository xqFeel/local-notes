import type { ActivityEdgeType } from '@/modules/activity'
import { clampNodeSize, clampNumber, type Vec3 } from './geometry'
import { FLOW3D_NODE_THEMES } from './presets'
import {
  DEFAULT_NODE_OPACITY,
  FLOW3D_FACES,
  MAX_NODE_OPACITY,
  MIN_NODE_OPACITY,
  defaultNodeSize,
  isFlow3DFace,
  isFlow3DEdgeShape,
  isFlow3DPrimitive,
  oppositeFace,
  type Flow3DCanonicalShape,
  type Flow3DDocument,
  type Flow3DEdge,
  type Flow3DFace,
  type Flow3DFrame,
  type Flow3DGrid,
  type Flow3DNode,
  type Flow3DPrimitive,
} from './types'

const EDGE_TYPES: ActivityEdgeType[] = ['flow', 'yes', 'no', 'error', 'async', 'response']
const THEME_IDS = new Set(FLOW3D_NODE_THEMES.map((theme) => theme.id))
const KIND_THEME_IDS: Record<string, string> = {
  ui: 'blue',
  action: 'slate',
  decision: 'amber',
  api: 'amber',
  service: 'violet',
  data: 'green',
  result: 'blue',
}

function themeFromKind(kind: string): string {
  return THEME_IDS.has(KIND_THEME_IDS[kind] ?? '') ? KIND_THEME_IDS[kind]! : 'blue'
}

/** Single persisted shape vocabulary shared by 2D and 3D views. */
export function shapeFromPrimitive(primitive: Flow3DPrimitive): Flow3DCanonicalShape {
  if (primitive === 'roundedBox') return 'rounded'
  if (primitive === 'sphere') return 'circle'
  if (primitive === 'cylinder') return 'cylinder'
  if (primitive === 'octahedron') return 'diamond'
  return 'rect'
}

export function primitiveFromShape(shape: unknown): Flow3DPrimitive | null {
  if (shape === 'rect' || shape === 'box') return 'box'
  if (shape === 'rounded' || shape === 'roundedBox') return 'roundedBox'
  if (shape === 'circle' || shape === 'sphere') return 'sphere'
  if (shape === 'diamond' || shape === 'octahedron') return 'octahedron'
  if (shape === 'cylinder') return 'cylinder'
  return null
}

export interface Layout2DTransform {
  centerX: number
  centerY: number
  scale: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function positive(value: unknown): number | null {
  const number = finite(value)
  return number !== null && number > 0 ? number : null
}

export function createLayout2DTransform(
  rawFrames: unknown[],
  rawNodes: unknown[],
  grid: Flow3DGrid,
): Layout2DTransform {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const include = (x: number, y: number, width: number, height: number) => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x + width)
    maxY = Math.max(maxY, y + height)
  }
  for (const frame of rawFrames) {
    if (!isRecord(frame)) continue
    include(
      finite(frame.x) ?? 0,
      finite(frame.y) ?? 0,
      positive(frame.width) ?? 380,
      positive(frame.height) ?? 220,
    )
  }
  for (const node of rawNodes) {
    if (!isRecord(node)) continue
    include(
      finite(node.x) ?? 0,
      finite(node.y) ?? 0,
      positive(node.width) ?? 190,
      positive(node.height) ?? 54,
    )
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { centerX: 0, centerY: 0, scale: 0.03 }
  }
  const width = Math.max(1, maxX - minX)
  const height = Math.max(1, maxY - minY)
  const scale = clampNumber(
    Math.min(
      0.05,
      (grid.max[0] - 2) / width,
      (grid.max[2] - 2) / height,
    ),
    0.0005,
    0.05,
  )
  return {
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    scale,
  }
}

export function extractBase2D(raw: Record<string, unknown>): Record<string, unknown> {
  const base = { ...raw }
  delete base.space3d
  return base
}

function normalizeSizeForPrimitive(
  primitive: Flow3DPrimitive,
  size: Vec3,
  grid: Flow3DGrid,
): Vec3 {
  return clampNodeSize(primitive, size, grid)
}

export function derive3DFrameFrom2D(
  raw: Record<string, unknown>,
  transform: Layout2DTransform,
  grid: Flow3DGrid,
): { position: Vec3; size: Vec3 } {
  const width2d = positive(raw.width) ?? 380
  const height2d = positive(raw.height) ?? 220
  const x2d = (finite(raw.x) ?? 0) + width2d / 2
  const y2d = (finite(raw.y) ?? 0) + height2d / 2
  const width = clampNumber(width2d * transform.scale, 3, grid.max[0] - 1)
  const depth = clampNumber(height2d * transform.scale, 3, grid.max[2] - 1)
  const height = clampNumber(height2d * transform.scale, 2, Math.min(6, grid.max[1]))
  return {
    position: [
      (x2d - transform.centerX) * transform.scale,
      height / 2,
      (y2d - transform.centerY) * transform.scale,
    ],
    size: [width, height, depth],
  }
}

export function derive3DNodeFrom2D(
  raw: Record<string, unknown>,
  transform: Layout2DTransform,
  grid: Flow3DGrid,
  rawFrameById: Map<string, Record<string, unknown>>,
): {
  position: Vec3
  size: Vec3
  primitive: Flow3DPrimitive
  theme: string
  opacity: number
  parentId?: string
} {
  const width2d = positive(raw.width) ?? 190
  const height2d = positive(raw.height) ?? 54
  const frame = typeof raw.parentId === 'string' ? rawFrameById.get(raw.parentId) : undefined
  const localX = finite(raw.x) ?? 0
  const localY = finite(raw.y) ?? 0
  const x2d = (frame ? finite(frame.x) ?? 0 : 0) + localX + width2d / 2
  const y2d = (frame ? finite(frame.y) ?? 0 : 0) + localY + height2d / 2
  const kind = typeof raw.kind === 'string' ? raw.kind : 'action'
  const rawShape = typeof raw.shape === 'string' ? raw.shape : ''
  const shape =
    rawShape ||
    (kind === 'decision' ? 'diamond' : kind === 'result' ? 'rounded' : 'rect')
  const primitive: Flow3DPrimitive =
    primitiveFromShape(shape) ??
    (shape === 'circle'
      ? 'sphere'
      : shape === 'diamond'
        ? 'octahedron'
        : shape === 'rounded'
          ? 'roundedBox'
          : 'box')
  let width = clampNumber(width2d * transform.scale, 1.2, 4)
  let height = clampNumber(height2d * transform.scale, 1.2, 4)
  let depth = width
  if (primitive === 'sphere' || primitive === 'octahedron') {
    const uniform = Math.max(width, height)
    width = uniform
    height = uniform
    depth = uniform
  }
  const size = normalizeSizeForPrimitive(primitive, [width, height, depth], grid)
  const theme =
    typeof raw.theme === 'string' && THEME_IDS.has(raw.theme)
      ? raw.theme
      : themeFromKind(kind)
  return {
    position: [
      (x2d - transform.centerX) * transform.scale,
      size[1] / 2,
      (y2d - transform.centerY) * transform.scale,
    ],
    size,
    primitive,
    theme,
    opacity: DEFAULT_NODE_OPACITY,
    ...(frame ? { parentId: String(raw.parentId) } : {}),
  }
}

export function map2DHandleToFace(handle: unknown): Flow3DFace | null {
  if (typeof handle !== 'string') return null
  if (handle.endsWith('right')) return '+x'
  if (handle.endsWith('left')) return '-x'
  if (handle.endsWith('top')) return '-z'
  if (handle.endsWith('bottom')) return '+z'
  if (handle === '+x' || handle === '-x' || handle === '+y' || handle === '-y' || handle === '+z' || handle === '-z') {
    return handle
  }
  return null
}

export function infer3DEdgeFaces(
  source: Flow3DNode | undefined,
  target: Flow3DNode | undefined,
  rawSourceHandle: unknown,
  rawTargetHandle: unknown,
): { sourceHandle: Flow3DFace; targetHandle: Flow3DFace } {
  const mappedSource = map2DHandleToFace(rawSourceHandle)
  const mappedTarget = map2DHandleToFace(rawTargetHandle)
  if (mappedSource && mappedTarget) {
    return { sourceHandle: mappedSource, targetHandle: mappedTarget }
  }
  if (source && target) {
    const dx = target.x - source.x
    const dz = target.z - source.z
    if (Math.abs(dx) >= Math.abs(dz)) {
      return dx >= 0
        ? { sourceHandle: '+x', targetHandle: '-x' }
        : { sourceHandle: '-x', targetHandle: '+x' }
    }
    return dz >= 0
      ? { sourceHandle: '+z', targetHandle: '-z' }
      : { sourceHandle: '-z', targetHandle: '+z' }
  }
  return { sourceHandle: mappedSource ?? '+x', targetHandle: mappedTarget ?? '-x' }
}

export function derive2DFrom3DFrame(frame: Flow3DFrame): {
  x: number
  y: number
  width: number
  height: number
} {
  const width = clampNumber(frame.width * 70, 300, 900)
  const height = clampNumber(frame.depth * 70, 200, 600)
  const centerX = 900 + frame.x * 70
  const centerY = 700 + frame.z * 70
  return {
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
  }
}

export function derive2DFrom3DNode(
  node: Flow3DNode,
  frames: Flow3DFrame[],
): { x: number; y: number; width: number; height: number; shape: string } {
  const width = clampNumber(node.width * 70, 120, 240)
  const height = clampNumber(node.height * 50, 54, 140)
  const centerX = 900 + node.x * 70
  const centerY = 700 + node.z * 70
  const shape = shapeFromPrimitive(node.primitive)
  const parent = node.parentId ? frames.find((frame) => frame.id === node.parentId) : undefined
  if (parent) {
    const frame2d = derive2DFrom3DFrame(parent)
    return {
      x: centerX - width / 2 - frame2d.x,
      y: centerY - height / 2 - frame2d.y,
      width,
      height,
      shape,
    }
  }
  return { x: centerX - width / 2, y: centerY - height / 2, width, height, shape }
}

function faceTo2DHandle(face: Flow3DFace | undefined, fallback: string): string {
  if (face === '+x') return 'connect-right'
  if (face === '-x') return 'connect-left'
  if (face === '+z') return 'connect-bottom'
  if (face === '-z') return 'connect-top'
  return fallback
}

export function serializeFlow3DDocument(
  state: {
    grid: Flow3DGrid
    frames: Flow3DFrame[]
    nodes: Flow3DNode[]
    edges: Flow3DEdge[]
    sequence: number
  },
  base: Record<string, unknown> | undefined,
  dimension: '2d' | '3d' = '3d',
): Flow3DDocument & Record<string, unknown> {
  const frameItems = state.frames.map((frame) => {
    const raw2d = { ...(frame._base ?? {}) }
    const derived = derive2DFrom3DFrame(frame)
    const baseItem: Record<string, unknown> = {
      ...raw2d,
      id: frame.id,
      title: frame.title,
      description: frame.description,
      x: finite(raw2d.x) ?? derived.x,
      y: finite(raw2d.y) ?? derived.y,
      width: positive(raw2d.width) ?? derived.width,
      height: positive(raw2d.height) ?? derived.height,
      space3d: {
        position: [frame.x, frame.y, frame.z],
        size: [frame.width, frame.height, frame.depth],
      },
    }
    return baseItem
  })

  const nodeItems = state.nodes.map((node) => {
    const raw2d = { ...(node._base ?? {}) }
    const derived = derive2DFrom3DNode(node, state.frames)
    const kind =
      typeof raw2d.kind === 'string' ? raw2d.kind : node.kind ?? 'action'
    const nodeTheme = node.theme ?? 'blue'
    const baseItem: Record<string, unknown> = {
      ...raw2d,
      id: node.id,
      kind,
      label: node.label,
      x: finite(raw2d.x) ?? derived.x,
      y: finite(raw2d.y) ?? derived.y,
      width: positive(raw2d.width) ?? derived.width,
      height: positive(raw2d.height) ?? derived.height,
      shape: shapeFromPrimitive(node.primitive),
      space3d: {
        position: [node.x, node.y, node.z],
        size: [node.width, node.height, node.depth],
        opacity: clampNumber(
          node.opacity ?? DEFAULT_NODE_OPACITY,
          MIN_NODE_OPACITY,
          MAX_NODE_OPACITY,
        ),
        ...(node.ports?.length ? { ports: node.ports } : {}),
      },
    }
    if (typeof raw2d.theme === 'string' || nodeTheme !== themeFromKind(kind)) {
      baseItem.theme = nodeTheme
    } else {
      delete baseItem.theme
    }
    if (node.parentId) baseItem.parentId = node.parentId
    else delete baseItem.parentId
    return baseItem
  })

  const edgeItems = state.edges.map((edge) => {
    const raw2d = { ...(edge._base ?? {}) }
    const source = state.nodes.find((node) => node.id === edge.source)
    const target = state.nodes.find((node) => node.id === edge.target)
    const faces = infer3DEdgeFaces(source, target, edge.sourceHandle, edge.targetHandle)
    const sourceHandle = edge.sourceHandle ?? faces.sourceHandle
    const targetHandle = edge.targetHandle ?? faces.targetHandle
    const baseItem: Record<string, unknown> = {
      ...raw2d,
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: EDGE_TYPES.includes(edge.type) ? edge.type : 'flow',
      sourceHandle:
        typeof raw2d.sourceHandle === 'string'
          ? raw2d.sourceHandle
          : faceTo2DHandle(sourceHandle, 'connect-right'),
      targetHandle:
        typeof raw2d.targetHandle === 'string'
          ? raw2d.targetHandle
          : faceTo2DHandle(targetHandle, 'connect-left'),
      space3d: {
        sourceHandle,
        targetHandle,
        edgeShape: isFlow3DEdgeShape(edge.edgeShape) ? edge.edgeShape : 'line',
        ...(edge.waypoints?.length ? { waypoints: edge.waypoints } : {}),
      },
    }
    if (edge.label !== undefined) baseItem.label = edge.label
    return baseItem
  })

  return {
    ...(base ?? {}),
    kind: typeof base?.kind === 'string' ? base.kind : 'local-notes.flow',
    schemaVersion: typeof base?.schemaVersion === 'number' ? base.schemaVersion : 1,
    updatedAt: new Date().toISOString(),
    sequence: state.sequence,
    dimension,
    grid: state.grid,
    frames: frameItems as unknown as Flow3DFrame[],
    nodes: nodeItems as unknown as Flow3DNode[],
    edges: edgeItems as unknown as Flow3DEdge[],
  }
}

export function normalizeSpace3DNode(raw: Record<string, unknown>) {
  const space = raw.space3d
  if (isRecord(space)) {
    const position = Array.isArray(space.position) ? space.position : null
    const size = Array.isArray(space.size) ? space.size : null
    if (
      position &&
      position.length === 3 &&
      position.every((value) => finite(value) !== null) &&
      size &&
      size.length === 3 &&
      size.every((value) => positive(value) !== null)
    ) {
      const primitive = isFlow3DPrimitive(space.primitive) ? space.primitive : undefined
      const ports = Array.isArray(space.ports) ? space.ports : undefined
      const opacity =
        typeof space.opacity === 'number' && Number.isFinite(space.opacity)
          ? clampNumber(space.opacity, MIN_NODE_OPACITY, MAX_NODE_OPACITY)
          : undefined
      return {
        position: [position[0], position[1], position[2]] as Vec3,
        size: [size[0], size[1], size[2]] as Vec3,
        ...(primitive !== undefined ? { primitive } : {}),
        ...(opacity !== undefined ? { opacity } : {}),
        ports: ports as Flow3DNode['ports'],
      }
    }
  }
  return null
}

export function normalizeSpace3DFrame(raw: Record<string, unknown>) {
  const space = raw.space3d
  if (!isRecord(space)) return null
  const position = Array.isArray(space.position) ? space.position : null
  const size = Array.isArray(space.size) ? space.size : null
  if (
    !position ||
    position.length !== 3 ||
    !position.every((value) => finite(value) !== null) ||
    !size ||
    size.length !== 3 ||
    !size.every((value) => positive(value) !== null)
  ) {
    return null
  }
  return {
    position: [position[0], position[1], position[2]] as Vec3,
    size: [size[0], size[1], size[2]] as Vec3,
  }
}

export function normalizeSpace3DEdge(raw: Record<string, unknown>) {
  const space = raw.space3d
  if (!isRecord(space)) return null
  const sourceHandle = isFlow3DFace(space.sourceHandle) ? space.sourceHandle : null
  const targetHandle = isFlow3DFace(space.targetHandle) ? space.targetHandle : null
  if (!sourceHandle || !targetHandle) return null
  return {
    sourceHandle,
    targetHandle,
    edgeShape: isFlow3DEdgeShape(space.edgeShape) ? space.edgeShape : 'line',
    waypoints: Array.isArray(space.waypoints) ? space.waypoints : undefined,
  }
}

export { FLOW3D_FACES, defaultNodeSize, oppositeFace }
