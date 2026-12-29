import type {
  ActivityEdge,
  ActivityEdgeType,
  ActivityFrame,
  ActivityNode,
} from '@/modules/activity'

export type FlowDimension = '2d' | '3d'
export type Flow3DPrimitive = 'box' | 'roundedBox' | 'sphere' | 'cylinder' | 'octahedron'
export type Flow3DCanonicalShape = 'rect' | 'rounded' | 'circle' | 'diamond' | 'cylinder'
export type Flow3DFace = '+x' | '-x' | '+y' | '-y' | '+z' | '-z'
export type Flow3DEdgeShape = 'line' | 'pipe'

export const FLOW3D_PRIMITIVES: Array<{ value: Flow3DPrimitive; label: string }> = [
  { value: 'box', label: '立方体' },
  { value: 'roundedBox', label: '圆角体' },
  { value: 'sphere', label: '球体' },
  { value: 'cylinder', label: '圆柱' },
  { value: 'octahedron', label: '菱形' },
]

export const FLOW3D_FACES: Flow3DFace[] = ['+x', '-x', '+y', '-y', '+z', '-z']
export const FLOW3D_EDGE_SHAPES: Array<{ value: Flow3DEdgeShape; label: string }> = [
  { value: 'line', label: '普通线' },
  { value: 'pipe', label: '管道' },
]

export interface Flow3DPort {
  face: Flow3DFace
  direction: 'in' | 'out' | 'inout'
  dataType: string
}

export interface Flow3DGrid {
  unit: number
  max: [number, number, number]
}

export interface Flow3DNodeSpace {
  position: [number, number, number]
  size: [number, number, number]
  /** Legacy field kept for reading older 3D files; new files store `shape` only. */
  primitive?: Flow3DPrimitive
  opacity?: number
  ports?: Flow3DPort[]
}

export interface Flow3DFrameSpace {
  position: [number, number, number]
  size: [number, number, number]
}

export interface Flow3DEdgeSpace {
  sourceHandle: Flow3DFace
  targetHandle: Flow3DFace
  edgeShape: Flow3DEdgeShape
  waypoints?: [number, number, number][]
}

export interface Flow3DNode extends ActivityNode {
  width: number
  height: number
  depth: number
  z: number
  primitive: Flow3DPrimitive
  opacity?: number
  theme?: string
  parentId?: string
  ports?: Flow3DPort[]
  _base?: Record<string, unknown>
  [key: string]: unknown
}

export interface Flow3DFrame extends ActivityFrame {
  z: number
  depth: number
  _base?: Record<string, unknown>
  [key: string]: unknown
}

export interface Flow3DEdge extends ActivityEdge {
  sourceHandle?: Flow3DFace
  targetHandle?: Flow3DFace
  type: ActivityEdgeType
  edgeShape: Flow3DEdgeShape
  waypoints?: [number, number, number][]
  _base?: Record<string, unknown>
  [key: string]: unknown
}

export interface Flow3DDocument {
  kind: string
  schemaVersion: number
  updatedAt?: string
  sequence: number
  dimension: '2d' | '3d'
  grid: Flow3DGrid
  frames: Flow3DFrame[]
  nodes: Flow3DNode[]
  edges: Flow3DEdge[]
  [key: string]: unknown
}

export interface Flow3DSnapshot {
  frames: Flow3DFrame[]
  nodes: Flow3DNode[]
  edges: Flow3DEdge[]
  sequence: number
}

export interface Flow3DSelection {
  kind: 'node' | 'edge' | 'frame'
  id: string
}

export interface Flow3DSelectionWaypoint {
  edgeId: string
  index: number
}

export const DEFAULT_FLOW3D_GRID: Flow3DGrid = {
  unit: 1,
  max: [48, 24, 48],
}

export const FLOW3D_MIN_SIZE = 0.5
export const FLOW3D_MAX_SIZE = 12
export const DEFAULT_NODE_OPACITY = 0.95
export const MIN_NODE_OPACITY = 0.15
export const MAX_NODE_OPACITY = 1

export function defaultNodeSize(primitive: Flow3DPrimitive): [number, number, number] {
  if (primitive === 'cylinder') return [1.6, 2.4, 1.6]
  if (primitive === 'roundedBox') return [2.2, 2, 1.8]
  return [2, 2, 2]
}

export function isFlow3DPrimitive(value: unknown): value is Flow3DPrimitive {
  return (
    value === 'box' ||
    value === 'roundedBox' ||
    value === 'sphere' ||
    value === 'cylinder' ||
    value === 'octahedron'
  )
}

export function isFlow3DFace(value: unknown): value is Flow3DFace {
  return typeof value === 'string' && (FLOW3D_FACES as string[]).includes(value)
}

export function isFlow3DEdgeShape(value: unknown): value is Flow3DEdgeShape {
  return value === 'line' || value === 'pipe'
}

export function faceVector(face: Flow3DFace): [number, number, number] {
  if (face === '+x') return [1, 0, 0]
  if (face === '-x') return [-1, 0, 0]
  if (face === '+y') return [0, 1, 0]
  if (face === '-y') return [0, -1, 0]
  if (face === '+z') return [0, 0, 1]
  return [0, 0, -1]
}

export function oppositeFace(face: Flow3DFace): Flow3DFace {
  if (face === '+x') return '-x'
  if (face === '-x') return '+x'
  if (face === '+y') return '-y'
  if (face === '-y') return '+y'
  if (face === '+z') return '-z'
  return '+z'
}
