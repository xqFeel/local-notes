import { create } from 'zustand'

export type ActivityNodeKind =
  | 'ui'
  | 'action'
  | 'decision'
  | 'service'
  | 'api'
  | 'data'
  | 'result'

export type ActivityEdgeType =
  | 'flow'
  | 'yes'
  | 'no'
  | 'error'
  | 'async'
  | 'response'

export type ActivityEdgeRoute =
  | 'rounded'
  | 'orthogonal'
  | 'bezier'
  | 'straight'
  | 'avoid'

const EDGE_ROUTE_VALUES = new Set<ActivityEdgeRoute>([
  'rounded',
  'orthogonal',
  'bezier',
  'straight',
  'avoid',
])

export type ActivityShape = 'rect' | 'rounded' | 'circle' | 'diamond'

export const ACTIVITY_SHAPES: Array<{
  value: ActivityShape
  label: string
}> = [
  { value: 'rect', label: '矩形' },
  { value: 'circle', label: '圆形' },
  { value: 'diamond', label: '菱形' },
  { value: 'rounded', label: '圆角矩形' },
]

export function defaultActivityShape(kind: ActivityNodeKind): ActivityShape {
  if (kind === 'decision') return 'diamond'
  if (kind === 'result') return 'rounded'
  return 'rect'
}

export function activityNodeSize(
  node: Pick<ActivityNode, 'kind' | 'shape' | 'width' | 'height'>,
): {
  width: number
  height: number
} {
  const shape = node.shape ?? defaultActivityShape(node.kind)
  let width = 190
  let height = 54
  if (shape === 'circle') {
    width = 120
    height = 120
  } else if (shape === 'diamond') {
    width = 150
    height = 92
  }
  if (typeof node.width === 'number' && Number.isFinite(node.width) && node.width > 0) {
    width = node.width
  }
  if (typeof node.height === 'number' && Number.isFinite(node.height) && node.height > 0) {
    height = node.height
  }
  return { width, height }
}

export interface ActivityFrame {
  id: string
  title: string
  description: string
  x: number
  y: number
  width: number
  height: number
}

export interface ActivityDetails {
  layout?: string[]
  colorTokens?: Record<string, string>
  states?: string[]
  breakpoints?: string[]
  contrast?: string
  inputs?: string
  outputs?: string
  errors?: string[]
  data?: string[]
  dependsOn?: string[]
  acceptance?: string[]
  terms?: string[]
}

export interface TermRef {
  sourcePath: string
  term: string
  type?: string
}

export interface ActivityNodeTab {
  id: string
  title: string
  content: string
}

export interface ActivityNode {
  id: string
  kind: ActivityNodeKind
  label: string
  x: number
  y: number
  parentId?: string
  shape?: ActivityShape
  theme?: string
  width?: number
  height?: number
  tabs?: ActivityNodeTab[]
  details?: ActivityDetails
  termRef?: TermRef
}

export interface ActivityEdge {
  id: string
  source: string
  target: string
  type: ActivityEdgeType
  label?: string
  sourceHandle?: string
  targetHandle?: string
  route?: ActivityEdgeRoute
}

export interface FrameRect {
  x: number
  y: number
  width: number
  height: number
}

export interface FlowSnapshot {
  frames: ActivityFrame[]
  nodes: ActivityNode[]
  edges: ActivityEdge[]
  sequence: number
}

const FRAME_GAP = 24

interface ActivityState {
  frames: ActivityFrame[]
  nodes: ActivityNode[]
  edges: ActivityEdge[]
  sequence: number
  version: number
  readOnly: boolean
  setReadOnly: (value: boolean) => void
  past: FlowSnapshot[]
  future: FlowSnapshot[]
  hydrate: (snapshot: FlowSnapshot) => boolean
  undo: () => void
  redo: () => void
  addFrame: (rect: FrameRect) => string | undefined
  removeFrame: (id: string) => void
  addNode: (
    kind: ActivityNodeKind,
    label: string,
    parentId: string | undefined,
    x: number,
    y: number,
    shape?: ActivityShape,
    termRef?: TermRef,
  ) => string | undefined
  renameNode: (id: string, label: string) => void
  setNodeTheme: (id: string, theme?: string) => void
  resizeNode: (id: string, next: { x?: number; y?: number; width: number; height: number }) => void
  addNodeTab: (id: string) => string | undefined
  setNodeTabContent: (nodeId: string, tabId: string, content: string) => void
  removeNodeTab: (nodeId: string, tabId: string) => void
  setNodePosition: (id: string, x: number, y: number) => void
  removeNode: (id: string) => void
  moveEntities: (input: {
    frames?: Array<{ id: string; x: number; y: number }>
    nodes?: Array<{ id: string; x: number; y: number; parentId?: string | null }>
  }) => void
  removeEntities: (input: {
    nodeIds?: string[]
    edgeIds?: string[]
    frameIds?: string[]
    keepFrameChildren?: boolean
  }) => void
  pasteClipboard: (
    payload: {
      frames: ActivityFrame[]
      nodes: ActivityNode[]
      edges: ActivityEdge[]
    },
    center: { x: number; y: number },
  ) => { frameIds: string[]; nodeIds: string[]; edgeIds: string[] }
  splitEdgeWithNode: (edgeId: string, point?: { x: number; y: number }) => string | undefined
  reorderFrames: (ids: string[]) => void
  addConnectedNode: (
    sourceId: string,
    side: 'top' | 'right' | 'bottom' | 'left',
    options?: { label?: string; kind?: ActivityNodeKind; shape?: ActivityShape },
  ) => { nodeId: string; edgeId: string } | undefined
  createFrameFromNodes: (nodeIds: string[]) => string | undefined
  removeNodeKeepingConnections: (id: string) => void
  addEdge: (
    source: string,
    target: string,
    type: ActivityEdgeType,
    sourceHandle?: string,
    targetHandle?: string,
  ) => void
  removeEdge: (id: string) => void
  setEdgeType: (id: string, type: ActivityEdgeType) => void
  setEdgeRoute: (id: string, route: ActivityEdgeRoute) => void
  setEdgeLabel: (id: string, label: string) => void
  renameFrame: (id: string, title: string) => void
  finishFrameDrag: (id: string, next: { x: number; y: number }) => void
  resizeFrame: (id: string, next: FrameRect) => void
  reconnectEdge: (
    id: string,
    next: {
      source: string
      target: string
      sourceHandle?: string
      targetHandle?: string
    },
  ) => void
}

const HISTORY_LIMIT = 100
let historySuppressed = false

type SnapshotSource = Pick<
  ActivityState,
  'frames' | 'nodes' | 'edges' | 'sequence'
>

function snapshotOf(state: SnapshotSource): FlowSnapshot {
  return {
    frames: state.frames,
    nodes: state.nodes,
    edges: state.edges,
    sequence: state.sequence,
  }
}

function maxNumericSuffix(ids: Iterable<string>): number {
  let max = 0
  for (const id of ids) {
    const match = /(\d+)$/.exec(id)
    if (!match) continue
    const value = Number(match[1])
    if (Number.isFinite(value) && value > max) max = value
  }
  return max
}

/**
 * Repair imported/legacy Flow snapshots before they reach the store:
 * unique ids, valid references, finite geometry and a sequence large enough
 * for future generated ids. Pure and idempotent.
 */
function sanitizeSnapshot(raw: FlowSnapshot): {
  snapshot: FlowSnapshot
  repaired: boolean
} {
  let repaired = false
  const frameIds = new Map<string, string>()
  const usedFrameIds = new Set<string>()
  const sanitizedFrames: ActivityFrame[] = []
  let generated = 0
  for (const frame of raw.frames ?? []) {
    if (!frame || typeof frame !== 'object') {
      repaired = true
      continue
    }
    let id = typeof frame.id === 'string' && frame.id ? frame.id : ''
    if (!id || usedFrameIds.has(id)) {
      do {
        generated += 1
        id = `frame-recovered-${generated}`
      } while (usedFrameIds.has(id))
      repaired = true
    }
    usedFrameIds.add(id)
    if (typeof frame.id === 'string') frameIds.set(frame.id, id)
    const x = Number.isFinite(frame.x) ? frame.x : 0
    const y = Number.isFinite(frame.y) ? frame.y : 0
    const width =
      Number.isFinite(frame.width) && frame.width > 0 ? frame.width : 380
    const height =
      Number.isFinite(frame.height) && frame.height > 0 ? frame.height : 220
    if (
      x !== frame.x ||
      y !== frame.y ||
      width !== frame.width ||
      height !== frame.height ||
      id !== frame.id
    ) {
      repaired = true
    }
    sanitizedFrames.push({
      ...frame,
      id,
      title: typeof frame.title === 'string' ? frame.title : '',
      description: typeof frame.description === 'string' ? frame.description : '',
      x,
      y,
      width,
      height,
    })
  }

  const usedNodeIds = new Set<string>()
  const nodeIds = new Map<string, string>()
  sanitizedFrames.forEach((frame) => usedNodeIds.add(frame.id))
  const sanitizedNodes: ActivityNode[] = []
  for (const node of raw.nodes ?? []) {
    if (!node || typeof node !== 'object') {
      repaired = true
      continue
    }
    let id = typeof node.id === 'string' && node.id ? node.id : ''
    if (!id || usedNodeIds.has(id)) {
      do {
        generated += 1
        id = `activity-recovered-${generated}`
      } while (usedNodeIds.has(id))
      repaired = true
    }
    usedNodeIds.add(id)
    if (typeof node.id === 'string') nodeIds.set(node.id, id)

    let parentId: string | undefined
    if (node.parentId !== undefined) {
      const mapped = frameIds.get(node.parentId)
      if (mapped) parentId = mapped
      else repaired = true
    }
    const x = Number.isFinite(node.x) ? node.x : 0
    const y = Number.isFinite(node.y) ? node.y : 0
    let width = node.width
    let height = node.height
    if (width !== undefined && (!Number.isFinite(width) || width <= 0)) {
      width = undefined
      repaired = true
    }
    if (height !== undefined && (!Number.isFinite(height) || height <= 0)) {
      height = undefined
      repaired = true
    }
    let tabs = node.tabs
    if (Array.isArray(tabs)) {
      const usedTabIds = new Set<string>()
      let tabCounter = 0
      tabs = tabs.map((tab) => {
        let tabId = typeof tab?.id === 'string' && tab.id ? tab.id : ''
        if (!tabId || usedTabIds.has(tabId)) {
          do {
            tabCounter += 1
            tabId = `tab-recovered-${tabCounter}`
          } while (usedTabIds.has(tabId))
          repaired = true
        }
        usedTabIds.add(tabId)
        return {
          ...tab,
          id: tabId,
          title: typeof tab?.title === 'string' ? tab.title : '说明',
          content: typeof tab?.content === 'string' ? tab.content : '',
        }
      })
    } else if (tabs !== undefined) {
      tabs = undefined
      repaired = true
    }
    if (
      x !== node.x ||
      y !== node.y ||
      id !== node.id ||
      parentId !== node.parentId ||
      width !== node.width ||
      height !== node.height
    ) {
      repaired = true
    }
    sanitizedNodes.push({
      ...node,
      id,
      label: typeof node.label === 'string' ? node.label : '',
      x,
      y,
      parentId,
      width,
      height,
      tabs,
    })
  }

  const usedEdgeIds = new Set<string>()
  const sanitizedEdges: ActivityEdge[] = []
  for (const edge of raw.edges ?? []) {
    if (!edge || typeof edge !== 'object') {
      repaired = true
      continue
    }
    const source = nodeIds.get(edge.source)
    const target = nodeIds.get(edge.target)
    if (!source || !target || source === target) {
      repaired = true
      continue
    }
    let id = typeof edge.id === 'string' && edge.id ? edge.id : ''
    if (!id || usedEdgeIds.has(id)) {
      do {
        generated += 1
        id = `activity-edge-recovered-${generated}`
      } while (usedEdgeIds.has(id))
      repaired = true
    }
    usedEdgeIds.add(id)
    let route = edge.route
    if (route !== undefined && !EDGE_ROUTE_VALUES.has(route)) {
      route = undefined
      repaired = true
    }
    if (id !== edge.id || source !== edge.source || target !== edge.target) {
      repaired = true
    }
    const sanitizedEdge: ActivityEdge = { ...edge, id, source, target }
    if (route === undefined) delete sanitizedEdge.route
    else sanitizedEdge.route = route
    sanitizedEdges.push(sanitizedEdge)
  }

  const maxSuffix = Math.max(
    maxNumericSuffix(sanitizedFrames.map((frame) => frame.id)),
    maxNumericSuffix(sanitizedNodes.map((node) => node.id)),
    maxNumericSuffix(sanitizedEdges.map((edge) => edge.id)),
  )
  const rawSequence = Number.isInteger(raw.sequence) && raw.sequence >= 0 ? raw.sequence : 0
  const sequence = Math.max(rawSequence, maxSuffix)
  if (sequence !== raw.sequence) repaired = true

  return {
    snapshot: {
      frames: sanitizedFrames,
      nodes: sanitizedNodes,
      edges: sanitizedEdges,
      sequence,
    },
    repaired,
  }
}

const idMapCache = new WeakMap<object, Map<string, unknown>>()

function cachedIdMap<T extends { id: string }>(items: T[]): Map<string, T> {
  let map = idMapCache.get(items) as Map<string, T> | undefined
  if (!map) {
    map = new Map(items.map((item) => [item.id, item]))
    idMapCache.set(items, map)
  }
  return map
}

export function getNodeMap(state: { nodes: ActivityNode[] }): Map<string, ActivityNode> {
  return cachedIdMap(state.nodes)
}

export function getFrameMap(state: { frames: ActivityFrame[] }): Map<string, ActivityFrame> {
  return cachedIdMap(state.frames)
}

export function getEdgeMap(state: { edges: ActivityEdge[] }): Map<string, ActivityEdge> {
  return cachedIdMap(state.edges)
}

export function getNodeById(
  state: { nodes: ActivityNode[] },
  id: string,
): ActivityNode | undefined {
  return getNodeMap(state).get(id)
}

export function getFrameById(
  state: { frames: ActivityFrame[] },
  id: string,
): ActivityFrame | undefined {
  return getFrameMap(state).get(id)
}

export function getEdgeById(
  state: { edges: ActivityEdge[] },
  id: string,
): ActivityEdge | undefined {
  return getEdgeMap(state).get(id)
}

function framesTooClose(a: FrameRect, b: FrameRect): boolean {
  return (
    a.x < b.x + b.width + FRAME_GAP &&
    a.x + a.width + FRAME_GAP > b.x &&
    a.y < b.y + b.height + FRAME_GAP &&
    a.y + a.height + FRAME_GAP > b.y
  )
}

/** Whether moving/resizing a frame to `next` keeps FRAME_GAP from every other frame. */
export function isFramePositionValid(
  frames: ActivityFrame[],
  id: string,
  next: { x: number; y: number; width?: number; height?: number },
): boolean {
  const frame = frames.find((item) => item.id === id)
  if (!frame) return true
  const rect: FrameRect = {
    x: next.x,
    y: next.y,
    width: next.width ?? frame.width,
    height: next.height ?? frame.height,
  }
  return !frames.some(
    (other) => other.id !== id && framesTooClose(rect, other),
  )
}

/**
 * Keep a frame at least FRAME_GAP away from every other frame in all
 * directions. Other frames stay put so frames can be arranged either
 * vertically or horizontally; the moved frame resolves to the nearest legal
 * position. Enumerating obstacle boundaries (instead of greedily jumping off
 * one conflict at a time) avoids oscillating between two neighbors when the
 * frame is too tall to fit between them.
 */
function resolveFramePosition(
  frames: ActivityFrame[],
  id: string,
  next: { x: number; y: number },
): { x: number; y: number } {
  const frame = frames.find((item) => item.id === id)
  if (!frame) return next
  const others = frames.filter((item) => item.id !== id)
  const origin = { x: next.x, y: next.y }
  const originRect: FrameRect = {
    x: origin.x,
    y: origin.y,
    width: frame.width,
    height: frame.height,
  }
  if (!others.some((other) => framesTooClose(originRect, other))) return origin

  const xs = new Set<number>([origin.x])
  const ys = new Set<number>([origin.y])
  for (const other of others) {
    xs.add(other.x + other.width + FRAME_GAP)
    xs.add(other.x - FRAME_GAP - frame.width)
    ys.add(other.y + other.height + FRAME_GAP)
    ys.add(other.y - FRAME_GAP - frame.height)
  }

  let best: { x: number; y: number } | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  let bestAxisChanges = 3
  for (const x of xs) {
    for (const y of ys) {
      const rect: FrameRect = { x, y, width: frame.width, height: frame.height }
      if (others.some((other) => framesTooClose(rect, other))) continue
      const dx = x - origin.x
      const dy = y - origin.y
      const distance = dx * dx + dy * dy
      const axisChanges = (dx !== 0 ? 1 : 0) + (dy !== 0 ? 1 : 0)
      if (
        distance < bestDistance - 1e-9 ||
        (Math.abs(distance - bestDistance) <= 1e-9 && axisChanges < bestAxisChanges)
      ) {
        best = { x, y }
        bestDistance = distance
        bestAxisChanges = axisChanges
      }
    }
  }
  return best ?? origin
}

/** Repair overlapping frames saved before the collision solver was fixed. */
function normalizeFrameLayout(frames: ActivityFrame[]): {
  frames: ActivityFrame[]
  changed: boolean
} {
  const result = frames.map((frame) => ({ ...frame }))
  let changed = false
  for (let index = 1; index < result.length; index += 1) {
    const frame = result[index]
    if (!frame) continue
    const rect: FrameRect = {
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
    }
    const conflictsEarlier = result
      .slice(0, index)
      .some((other) => framesTooClose(rect, other))
    if (!conflictsEarlier) continue
    const resolved = resolveFramePosition(result, frame.id, {
      x: frame.x,
      y: frame.y,
    })
    if (resolved.x !== frame.x || resolved.y !== frame.y) {
      result[index] = { ...frame, ...resolved }
      changed = true
    }
  }
  return { frames: changed ? result : frames, changed }
}

function shiftFramesOnResize(
  frames: ActivityFrame[],
  frame: ActivityFrame,
  next: FrameRect,
): ActivityFrame[] {
  const old = {
    x: frame.x,
    y: frame.y,
    width: frame.width,
    height: frame.height,
  }
  const dx = next.x - old.x
  const dy = next.y - old.y
  const dw = next.width - old.width
  const dh = next.height - old.height

  const shifted = frames.map((other) => {
    if (other.id === frame.id) {
      return { ...other, ...next }
    }
    let x = other.x
    let y = other.y

    const horizontalProximity =
      other.x < old.x + old.width + FRAME_GAP &&
      other.x + other.width + FRAME_GAP > old.x
    const verticalProximity =
      other.y < old.y + old.height + FRAME_GAP &&
      other.y + other.height + FRAME_GAP > old.y

    if (other.y >= old.y + old.height && horizontalProximity) {
      y += dy + dh
    } else if (other.y + other.height <= old.y && horizontalProximity) {
      y += dy
    }

    if (other.x >= old.x + old.width && verticalProximity) {
      x += dx + dw
    } else if (other.x + other.width <= old.x && verticalProximity) {
      x += dx
    }
    return x === other.x && y === other.y ? other : { ...other, x, y }
  })

  // Growing in both directions can reach frames that were diagonal to the old
  // rect and therefore not shifted above. Resolve any remaining conflicts
  // while keeping the resized frame fixed.
  for (let pass = 0; pass < frames.length; pass += 1) {
    let moved = false
    for (let index = 0; index < shifted.length; index += 1) {
      const other = shifted[index]
      if (!other || other.id === frame.id) continue
      const rect: FrameRect = {
        x: other.x,
        y: other.y,
        width: other.width,
        height: other.height,
      }
      const conflicts = shifted.some(
        (item) => item.id !== other.id && framesTooClose(rect, item),
      )
      if (!conflicts) continue
      const resolved = resolveFramePosition(shifted, other.id, {
        x: other.x,
        y: other.y,
      })
      if (resolved.x !== other.x || resolved.y !== other.y) {
        shifted[index] = { ...other, ...resolved }
        moved = true
      }
    }
    if (!moved) break
  }

  return shifted
}

/**
 * Compute the next frames and node positions for a frame resize without
 * mutating state. Used both for live resize preview and for the committed
 * store action so the two never drift apart.
 */
export function planFrameResize(
  frames: ActivityFrame[],
  nodes: ActivityNode[],
  id: string,
  next: FrameRect,
): { frames: ActivityFrame[]; nodes: ActivityNode[]; changed: boolean } | null {
  const frame = frames.find((item) => item.id === id)
  if (!frame) return null
  const resolvedNext: FrameRect = {
    x: Number.isFinite(next.x) ? next.x : frame.x,
    y: Number.isFinite(next.y) ? next.y : frame.y,
    width: Number.isFinite(next.width) ? next.width : frame.width,
    height: Number.isFinite(next.height) ? next.height : frame.height,
  }
  const dx = resolvedNext.x - frame.x
  const dy = resolvedNext.y - frame.y
  const nextFrames = shiftFramesOnResize(frames, frame, resolvedNext)
  const framesChanged =
    nextFrames.length !== frames.length ||
    nextFrames.some((item, index) => {
      const previous = frames[index]
      return (
        !previous ||
        previous.id !== item.id ||
        previous.x !== item.x ||
        previous.y !== item.y ||
        previous.width !== item.width ||
        previous.height !== item.height
      )
    })
  let changed =
    dx !== 0 ||
    dy !== 0 ||
    resolvedNext.width !== frame.width ||
    resolvedNext.height !== frame.height ||
    framesChanged
  if (!changed) {
    return { frames, nodes, changed: false }
  }
  let nextNodes = nodes
  if (dx !== 0 || dy !== 0) {
    let nodesChanged = false
    nextNodes = nodes.map((node) => {
      if (node.parentId !== id) return node
      nodesChanged = true
      return { ...node, x: node.x - dx, y: node.y - dy }
    })
    changed = changed || nodesChanged
  }
  return { frames: nextFrames, nodes: nextNodes, changed }
}

export const useActivityStore = create<ActivityState>((set, get) => ({
  frames: [],
  nodes: [],
  edges: [],
  sequence: 0,
  version: 0,
  readOnly: false,
  past: [],
  future: [],

  setReadOnly: (value) => {
    if (get().readOnly === value) return
    set({ readOnly: value })
  },

  hydrate: (snapshot) => {
    const sanitized = sanitizeSnapshot(snapshot)
    const clean = sanitized.snapshot
    const layout = normalizeFrameLayout(clean.frames)
    historySuppressed = true
    set((state) => ({
      frames: layout.frames.map((frame) => ({ ...frame })),
      nodes: clean.nodes.map((node) => ({
        ...node,
        tabs: node.tabs?.map((tab) => ({ ...tab })),
        termRef: node.termRef ? { ...node.termRef } : undefined,
      })),
      edges: clean.edges.map((edge) => ({ ...edge })),
      sequence: clean.sequence,
      past: [],
      future: [],
      version: state.version + 1,
    }))
    historySuppressed = false
    return layout.changed || sanitized.repaired
  },

  undo: () => {
    if (get().readOnly) return
    const current = get()
    const entry = current.past[current.past.length - 1]
    if (!entry) return
    historySuppressed = true
    set((state) => ({
      frames: entry.frames,
      nodes: entry.nodes,
      edges: entry.edges,
      sequence: entry.sequence,
      past: state.past.slice(0, -1),
      future: [...state.future, snapshotOf(state)].slice(-HISTORY_LIMIT),
      version: state.version + 1,
    }))
    historySuppressed = false
  },

  redo: () => {
    if (get().readOnly) return
    const current = get()
    const entry = current.future[current.future.length - 1]
    if (!entry) return
    historySuppressed = true
    set((state) => ({
      frames: entry.frames,
      nodes: entry.nodes,
      edges: entry.edges,
      sequence: entry.sequence,
      past: [...state.past, snapshotOf(state)].slice(-HISTORY_LIMIT),
      future: state.future.slice(0, -1),
      version: state.version + 1,
    }))
    historySuppressed = false
  },

  addFrame: (rect) => {
    if (get().readOnly) return undefined
    const state = get()
    const sequence = state.sequence + 1
    const id = `frame-custom-${sequence}`
    const count =
      state.frames.filter((frame) => frame.id.startsWith('frame-custom-')).length + 1
    const width = Math.max(380, Math.round(rect.width))
    const height = Math.max(220, Math.round(rect.height))
    const draft: ActivityFrame = {
      id,
      title: `自定义 Frame ${count}`,
      description: '手动添加的补充区域：放置本页补充节点',
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width,
      height,
    }
    const resolved = resolveFramePosition(
      [...state.frames, draft],
      id,
      { x: draft.x, y: draft.y },
    )
    const frame: ActivityFrame = { ...draft, ...resolved }
    const nodes = state.nodes.map((node) => {
      if (node.parentId) return node
      const size = activityNodeSize(node)
      const centerX = node.x + size.width / 2
      const centerY = node.y + size.height / 2
      if (
        centerX >= frame.x &&
        centerX <= frame.x + frame.width &&
        centerY >= frame.y &&
        centerY <= frame.y + frame.height
      ) {
        return {
          ...node,
          parentId: frame.id,
          x: node.x - frame.x,
          y: node.y - frame.y,
        }
      }
      return node
    })
    set({
      frames: [...state.frames, frame],
      nodes,
      sequence,
      version: state.version + 1,
    })
    return id
  },

  removeFrame: (id) => {
    get().removeEntities({ frameIds: [id] })
  },

  addNode: (kind, label, parentId, x, y, shape, termRef) => {
    if (get().readOnly) return undefined
    const state = get()
    const sequence = state.sequence + 1
    const id = `activity-${sequence}`
    set({
      nodes: [
        ...state.nodes,
        { id, kind, label, x, y, parentId, shape, termRef },
      ],
      sequence,
      version: state.version + 1,
    })
    return id
  },

  renameNode: (id, label) => {
    if (get().readOnly) return
    set((state) => {
      const target = state.nodes.find((node) => node.id === id)
      if (!target || target.termRef || target.label === label) return state
      return {
        nodes: state.nodes.map((node) =>
          node.id === id ? { ...node, label } : node,
        ),
        version: state.version + 1,
      }
    })
  },

  setNodeTheme: (id, theme) => {
    if (get().readOnly) return
    set((state) => {
      const target = state.nodes.find((node) => node.id === id)
      if (!target || (target.theme ?? undefined) === (theme || undefined)) return state
      return {
        nodes: state.nodes.map((node) =>
          node.id === id ? { ...node, theme: theme || undefined } : node,
        ),
        version: state.version + 1,
      }
    })
  },

  resizeNode: (id, next) => {
    if (get().readOnly) return
    set((state) => {
      const target = state.nodes.find((node) => node.id === id)
      if (!target) return state
      let width = Math.max(80, Math.round(next.width))
      let height = Math.max(36, Math.round(next.height))
      const shape = target.shape ?? defaultActivityShape(target.kind)
      if (shape === 'circle') {
        const side = Math.max(width, height, 90)
        width = side
        height = side
      }
      const x = next.x === undefined ? target.x : Math.round(next.x)
      const y = next.y === undefined ? target.y : Math.round(next.y)
      if (
        target.x === x &&
        target.y === y &&
        target.width === width &&
        target.height === height
      ) {
        return state
      }
      return {
        nodes: state.nodes.map((node) =>
          node.id === id ? { ...node, x, y, width, height } : node,
        ),
        version: state.version + 1,
      }
    })
  },

  addNodeTab: (id) => {
    if (get().readOnly) return undefined
    const state = get()
    const target = state.nodes.find((node) => node.id === id)
    if (!target || target.termRef) return undefined
    const tabs = target.tabs ?? []
    const baseId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const tabId = `tab-${baseId}`
    let titleIndex = 1
    let title = '说明'
    while (tabs.some((tab) => tab.title === title)) {
      titleIndex += 1
      title = `说明 ${titleIndex}`
    }
    set({
      nodes: state.nodes.map((node) =>
        node.id === id
          ? { ...node, tabs: [...tabs, { id: tabId, title, content: '' }] }
          : node,
      ),
      version: state.version + 1,
    })
    return tabId
  },

  setNodeTabContent: (nodeId, tabId, content) => {
    if (get().readOnly) return
    set((state) => {
      const target = state.nodes.find((node) => node.id === nodeId)
      if (!target || target.termRef || !target.tabs) return state
      let changed = false
      const tabs = target.tabs.map((tab) => {
        if (tab.id !== tabId || tab.content === content) return tab
        changed = true
        return { ...tab, content }
      })
      if (!changed) return state
      return {
        nodes: state.nodes.map((node) =>
          node.id === nodeId ? { ...node, tabs } : node,
        ),
        version: state.version + 1,
      }
    })
  },

  removeNodeTab: (nodeId, tabId) => {
    if (get().readOnly) return
    set((state) => {
      const target = state.nodes.find((node) => node.id === nodeId)
      if (!target || target.termRef || !target.tabs) return state
      const tabs = target.tabs.filter((tab) => tab.id !== tabId)
      if (tabs.length === target.tabs.length) return state
      return {
        nodes: state.nodes.map((node) =>
          node.id === nodeId ? { ...node, tabs: tabs.length ? tabs : undefined } : node,
        ),
        version: state.version + 1,
      }
    })
  },

  setNodePosition: (id, x, y) => {
    if (get().readOnly) return
    set((state) => {
      let changed = false
      const nodes = state.nodes.map((node) => {
        if (node.id !== id || (node.x === x && node.y === y)) return node
        changed = true
        return { ...node, x, y }
      })
      return changed ? { nodes, version: state.version + 1 } : state
    })
  },

  removeNode: (id) => {
    if (get().readOnly) return
    get().removeEntities({ nodeIds: [id] })
  },

  moveEntities: ({ frames: frameUpdates = [], nodes: nodeUpdates = [] }) => {
    if (get().readOnly) return
    if (!frameUpdates.length && !nodeUpdates.length) return
    set((state) => {
      let frames = state.frames
      let changed = false

      if (frameUpdates.length) {
        const requested = new Map(frameUpdates.map((update) => [update.id, update]))
        let nextFrames = state.frames.map((frame) => {
          const update = requested.get(frame.id)
          if (!update) return frame
          if (!Number.isFinite(update.x) || !Number.isFinite(update.y)) return frame
          if (frame.x === update.x && frame.y === update.y) return frame
          changed = true
          return { ...frame, x: update.x, y: update.y }
        })
        for (const update of frameUpdates) {
          if (!Number.isFinite(update.x) || !Number.isFinite(update.y)) continue
          const current = nextFrames.find((frame) => frame.id === update.id)
          if (!current) continue
          const resolved = resolveFramePosition(nextFrames, update.id, {
            x: current.x,
            y: current.y,
          })
          if (resolved.x === current.x && resolved.y === current.y) continue
          changed = true
          nextFrames = nextFrames.map((frame) =>
            frame.id === update.id ? { ...frame, ...resolved } : frame,
          )
        }
        frames = nextFrames
      }

      let nodes = state.nodes
      if (nodeUpdates.length) {
        const requested = new Map(nodeUpdates.map((update) => [update.id, update]))
        nodes = state.nodes.map((node) => {
          const update = requested.get(node.id)
          if (!update) return node
          if (!Number.isFinite(update.x) || !Number.isFinite(update.y)) return node
          const hasParentUpdate = update.parentId !== undefined
          const nextParentId = hasParentUpdate
            ? (update.parentId ?? undefined)
            : node.parentId
          if (
            node.x === update.x &&
            node.y === update.y &&
            node.parentId === nextParentId
          ) {
            return node
          }
          changed = true
          return hasParentUpdate
            ? { ...node, x: update.x, y: update.y, parentId: nextParentId }
            : { ...node, x: update.x, y: update.y }
        })
      }

      if (!changed) return state
      return { frames, nodes, version: state.version + 1 }
    })
  },

  removeEntities: ({
    nodeIds = [],
    edgeIds = [],
    frameIds = [],
    keepFrameChildren = true,
  }) => {
    if (get().readOnly) return
    set((state) => {
      const requestedFrameIds = new Set(frameIds)
      const requestedNodeIds = new Set<string>()
      const requestedEdgeIds = new Set(edgeIds)

      for (const id of nodeIds) {
        if (state.frames.some((frame) => frame.id === id)) requestedFrameIds.add(id)
        else requestedNodeIds.add(id)
      }

      const framesToRemove = state.frames.filter((frame) =>
        requestedFrameIds.has(frame.id),
      )
      const framesById = new Map(framesToRemove.map((frame) => [frame.id, frame]))

      // Children of a removed frame are preserved and become top-level nodes.
      const protectedNodeIds = new Set<string>()
      if (keepFrameChildren) {
        for (const node of state.nodes) {
          if (node.parentId && framesById.has(node.parentId)) {
            protectedNodeIds.add(node.id)
          }
        }
      }

      const nodesToRemove = new Set<string>()
      for (const id of requestedNodeIds) {
        if (protectedNodeIds.has(id)) continue
        if (state.nodes.some((node) => node.id === id)) nodesToRemove.add(id)
      }

      for (const edge of state.edges) {
        if (nodesToRemove.has(edge.source) || nodesToRemove.has(edge.target)) {
          requestedEdgeIds.add(edge.id)
        }
      }

      if (
        !framesToRemove.length &&
        !nodesToRemove.size &&
        !requestedEdgeIds.size
      ) {
        return state
      }

      const nextFrames = framesToRemove.length
        ? state.frames.filter((frame) => !framesById.has(frame.id))
        : state.frames

      const nextNodes = state.nodes
        .filter((node) => !nodesToRemove.has(node.id))
        .map((node) => {
          if (!node.parentId) return node
          const frame = framesById.get(node.parentId)
          if (!frame) return node
          return {
            ...node,
            parentId: undefined,
            x: node.x + frame.x,
            y: node.y + frame.y,
          }
        })

      const nextEdges = state.edges.filter((edge) => !requestedEdgeIds.has(edge.id))

      return {
        frames: nextFrames,
        nodes: nextNodes,
        edges: nextEdges,
        version: state.version + 1,
      }
    })
  },

  addEdge: (source, target, type, sourceHandle, targetHandle) => {
    if (get().readOnly) return
    if (source === target) return
    const state = get()
    if (
      state.edges.some(
        (edge) =>
          edge.source === source &&
          edge.target === target &&
          (edge.sourceHandle ?? '') === (sourceHandle ?? '') &&
          (edge.targetHandle ?? '') === (targetHandle ?? ''),
      )
    ) {
      return
    }
    const sequence = state.sequence + 1
    const edge: ActivityEdge = {
      id: `activity-edge-${sequence}`,
      source,
      target,
      type,
      label: type === 'yes' ? 'Yes' : type === 'no' ? 'No' : undefined,
      sourceHandle,
      targetHandle,
    }
    set({
      edges: [...state.edges, edge],
      sequence,
      version: state.version + 1,
    })
  },

  removeEdge: (id) => {
    if (get().readOnly) return
    get().removeEntities({ edgeIds: [id] })
  },

  setEdgeType: (id, type) => {
    if (get().readOnly) return
    set((state) => {
      const target = state.edges.find((edge) => edge.id === id)
      if (!target || target.type === type) return state
      return {
        edges: state.edges.map((edge) =>
          edge.id === id ? { ...edge, type } : edge,
        ),
        version: state.version + 1,
      }
    })
  },

  setEdgeRoute: (id, route) => {
    if (get().readOnly) return
    set((state) => {
      const target = state.edges.find((edge) => edge.id === id)
      if (!target || (target.route ?? 'rounded') === route) return state
      return {
        edges: state.edges.map((edge) =>
          edge.id === id ? { ...edge, route } : edge,
        ),
        version: state.version + 1,
      }
    })
  },

  setEdgeLabel: (id, label) => {
    if (get().readOnly) return
    const next = label.trim() || undefined
    set((state) => {
      const target = state.edges.find((edge) => edge.id === id)
      if (!target || (target.label ?? undefined) === next) return state
      return {
        edges: state.edges.map((edge) =>
          edge.id === id ? { ...edge, label: next } : edge,
        ),
        version: state.version + 1,
      }
    })
  },

  renameFrame: (id, title) => {
    if (get().readOnly) return
    set((state) => {
      const target = state.frames.find((frame) => frame.id === id)
      if (!target || target.title === title) return state
      return {
        frames: state.frames.map((frame) =>
          frame.id === id ? { ...frame, title } : frame,
        ),
        version: state.version + 1,
      }
    })
  },

  finishFrameDrag: (id, next) => {
    if (get().readOnly) return
    set((state) => {
      const frame = state.frames.find((item) => item.id === id)
      if (!frame) return state
      const resolved = resolveFramePosition(state.frames, id, next)
      if (resolved.x === frame.x && resolved.y === frame.y) return state
      return {
        frames: state.frames.map((item) =>
          item.id === id ? { ...item, ...resolved } : item,
        ),
        version: state.version + 1,
      }
    })
  },

  resizeFrame: (id, next) => {
    if (get().readOnly) return
    set((state) => {
      const plan = planFrameResize(state.frames, state.nodes, id, next)
      if (!plan || !plan.changed) return state
      return {
        frames: plan.frames,
        nodes: plan.nodes,
        version: state.version + 1,
      }
    })
  },

  pasteClipboard: (payload, center) => {
    const empty = { frameIds: [], nodeIds: [], edgeIds: [] }
    if (
      !payload ||
      !Array.isArray(payload.frames) ||
      !Array.isArray(payload.nodes) ||
      !Array.isArray(payload.edges)
    ) {
      return empty
    }
    if (get().readOnly) return empty
    if (!payload.frames.length && !payload.nodes.length) return empty
    const state = get()
    const frameIdMap = new Map<string, string>()
    const nodeIdMap = new Map<string, string>()
    const oldFramesById = new Map(payload.frames.map((frame) => [frame.id, frame]))

    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (const frame of payload.frames) {
      minX = Math.min(minX, frame.x)
      minY = Math.min(minY, frame.y)
      maxX = Math.max(maxX, frame.x + frame.width)
      maxY = Math.max(maxY, frame.y + frame.height)
    }
    for (const node of payload.nodes) {
      const parent = node.parentId ? oldFramesById.get(node.parentId) : undefined
      const absX = (parent?.x ?? 0) + node.x
      const absY = (parent?.y ?? 0) + node.y
      const size = activityNodeSize(node)
      minX = Math.min(minX, absX)
      minY = Math.min(minY, absY)
      maxX = Math.max(maxX, absX + size.width)
      maxY = Math.max(maxY, absY + size.height)
    }
    if (!Number.isFinite(minX)) return empty
    const offsetX = center.x - (minX + maxX) / 2
    const offsetY = center.y - (minY + maxY) / 2

    let sequence = state.sequence
    const nextFrames = [...state.frames]
    const createdFrameIds: string[] = []
    for (const frame of payload.frames) {
      sequence += 1
      const id = `frame-paste-${sequence}`
      frameIdMap.set(frame.id, id)
      createdFrameIds.push(id)
      const draft: ActivityFrame = {
        ...frame,
        id,
        x: Math.round(frame.x + offsetX),
        y: Math.round(frame.y + offsetY),
        title: frame.title || '粘贴的 Frame',
      }
      const resolved = resolveFramePosition(nextFrames, id, {
        x: draft.x,
        y: draft.y,
      })
      nextFrames.push({ ...draft, ...resolved })
    }

    const nextNodes = [...state.nodes]
    const createdNodeIds: string[] = []
    for (const node of payload.nodes) {
      sequence += 1
      const id = `activity-${sequence}`
      nodeIdMap.set(node.id, id)
      createdNodeIds.push(id)
      const mappedParent = node.parentId ? frameIdMap.get(node.parentId) : undefined
      const x = mappedParent ? node.x : Math.round(node.x + offsetX)
      const y = mappedParent ? node.y : Math.round(node.y + offsetY)
      nextNodes.push({
        ...node,
        id,
        parentId: mappedParent,
        x,
        y,
        tabs: node.tabs?.map((tab) => ({ ...tab, id: `tab-${sequence}-${tab.id}` })),
        termRef: node.termRef ? { ...node.termRef } : undefined,
      })
    }

    const createdEdgeIds: string[] = []
    const nextEdges = [...state.edges]
    for (const edge of payload.edges) {
      const source = nodeIdMap.get(edge.source)
      const target = nodeIdMap.get(edge.target)
      if (!source || !target || source === target) continue
      sequence += 1
      const id = `activity-edge-${sequence}`
      createdEdgeIds.push(id)
      nextEdges.push({
        ...edge,
        id,
        source,
        target,
      })
    }

    set({
      frames: nextFrames,
      nodes: nextNodes,
      edges: nextEdges,
      sequence,
      version: state.version + 1,
    })
    return {
      frameIds: createdFrameIds,
      nodeIds: createdNodeIds,
      edgeIds: createdEdgeIds,
    }
  },

  splitEdgeWithNode: (edgeId, point) => {
    if (get().readOnly) return undefined
    const state = get()
    const edge = state.edges.find((item) => item.id === edgeId)
    if (!edge) return undefined
    const sourceNode = state.nodes.find((node) => node.id === edge.source)
    const targetNode = state.nodes.find((node) => node.id === edge.target)
    if (!sourceNode || !targetNode) return undefined
    const frameMap = new Map(state.frames.map((frame) => [frame.id, frame]))
    const sourceFrame = sourceNode.parentId ? frameMap.get(sourceNode.parentId) : undefined
    const targetFrame = targetNode.parentId ? frameMap.get(targetNode.parentId) : undefined
    const sourceSize = activityNodeSize(sourceNode)
    const targetSize = activityNodeSize(targetNode)
    const sourceAbsX = (sourceFrame?.x ?? 0) + sourceNode.x
    const sourceAbsY = (sourceFrame?.y ?? 0) + sourceNode.y
    const targetAbsX = (targetFrame?.x ?? 0) + targetNode.x
    const targetAbsY = (targetFrame?.y ?? 0) + targetNode.y
    const newNodeSize = activityNodeSize({ kind: 'action', shape: 'rect' })
    const midpoint = point ?? {
      x:
        (sourceAbsX + sourceSize.width / 2 + targetAbsX + targetSize.width / 2) / 2 -
        newNodeSize.width / 2,
      y:
        (sourceAbsY + sourceSize.height / 2 + targetAbsY + targetSize.height / 2) / 2 -
        newNodeSize.height / 2,
    }
    const sharedParent =
      sourceNode.parentId && sourceNode.parentId === targetNode.parentId
        ? frameMap.get(sourceNode.parentId)
        : undefined
    const parentId = sharedParent?.id
    let x = sharedParent ? midpoint.x - sharedParent.x : midpoint.x
    let y = sharedParent ? midpoint.y - sharedParent.y : midpoint.y
    if (sharedParent) {
      const maxX = sharedParent.width - newNodeSize.width - 16
      const maxY = sharedParent.height - newNodeSize.height - 10
      x = maxX >= 16 ? Math.min(Math.max(x, 16), maxX) : Math.max(0, x)
      y = maxY >= 56 ? Math.min(Math.max(y, 56), maxY) : Math.max(0, y)
    }
    let sequence = state.sequence + 1
    const nodeId = `activity-${sequence}`
    const newNode: ActivityNode = {
      id: nodeId,
      kind: 'action',
      label: '新节点',
      x: Math.round(x),
      y: Math.round(y),
      parentId,
      shape: 'rect',
    }
    sequence += 1
    const secondEdgeId = `activity-edge-${sequence}`
    const nextEdges = state.edges.map((item) =>
      item.id === edgeId
        ? {
            ...item,
            target: nodeId,
            targetHandle: undefined,
          }
        : item,
    )
    nextEdges.push({
      id: secondEdgeId,
      source: nodeId,
      target: edge.target,
      type: 'flow',
      sourceHandle: undefined,
      targetHandle: edge.targetHandle,
    })
    set({
      nodes: [...state.nodes, newNode],
      edges: nextEdges,
      sequence,
      version: state.version + 1,
    })
    return nodeId
  },

  reorderFrames: (ids) => {
    if (get().readOnly) return
    set((state) => {
      if (ids.length !== state.frames.length) return state
      const byId = new Map(state.frames.map((frame) => [frame.id, frame]))
      const seen = new Set<string>()
      const next: ActivityFrame[] = []
      for (const id of ids) {
        const frame = byId.get(id)
        if (!frame || seen.has(id)) return state
        seen.add(id)
        next.push(frame)
      }
      if (next.every((frame, index) => frame === state.frames[index])) return state
      return { frames: next, version: state.version + 1 }
    })
  },

  addConnectedNode: (sourceId, side, options = {}) => {
    if (get().readOnly) return undefined
    const state = get()
    const source = state.nodes.find((node) => node.id === sourceId)
    if (!source) return undefined
    const kind = options.kind ?? 'action'
    const shape = options.shape ?? defaultActivityShape(kind)
    const sourceSize = activityNodeSize(source)
    const newSize = activityNodeSize({ kind, shape })
    const frameMap = new Map(state.frames.map((frame) => [frame.id, frame]))
    const sourceFrame = source.parentId ? frameMap.get(source.parentId) : undefined
    const absX = (sourceFrame?.x ?? 0) + source.x
    const absY = (sourceFrame?.y ?? 0) + source.y
    const gap = 64
    let nextAbsX = absX
    let nextAbsY = absY
    if (side === 'bottom') {
      nextAbsX = absX + (sourceSize.width - newSize.width) / 2
      nextAbsY = absY + sourceSize.height + gap
    } else if (side === 'top') {
      nextAbsX = absX + (sourceSize.width - newSize.width) / 2
      nextAbsY = absY - gap - newSize.height
    } else if (side === 'right') {
      nextAbsX = absX + sourceSize.width + gap
      nextAbsY = absY + (sourceSize.height - newSize.height) / 2
    } else {
      nextAbsX = absX - gap - newSize.width
      nextAbsY = absY + (sourceSize.height - newSize.height) / 2
    }
    let x = sourceFrame ? nextAbsX - sourceFrame.x : nextAbsX
    let y = sourceFrame ? nextAbsY - sourceFrame.y : nextAbsY
    if (sourceFrame) {
      const maxX = sourceFrame.width - newSize.width - 16
      const maxY = sourceFrame.height - newSize.height - 10
      x = maxX >= 16 ? Math.min(Math.max(x, 16), maxX) : Math.max(0, x)
      y = maxY >= 56 ? Math.min(Math.max(y, 56), maxY) : Math.max(0, y)
    }
    let sequence = state.sequence + 1
    const nodeId = `activity-${sequence}`
    sequence += 1
    const edgeId = `activity-edge-${sequence}`
    const newNode: ActivityNode = {
      id: nodeId,
      kind,
      label: options.label ?? '新节点',
      x: Math.round(x),
      y: Math.round(y),
      parentId: source.parentId,
      shape,
    }
    const handleMap = {
      bottom: { source: 'connect-bottom', target: 'connect-top' },
      top: { source: 'connect-top', target: 'connect-bottom' },
      right: { source: 'connect-right', target: 'connect-left' },
      left: { source: 'connect-left', target: 'connect-right' },
    } as const
    let type: ActivityEdgeType = 'flow'
    if (source.kind === 'decision') {
      if (side === 'bottom') type = 'yes'
      else if (side === 'right') type = 'no'
    }
    const edge: ActivityEdge = {
      id: edgeId,
      source: sourceId,
      target: nodeId,
      type,
      label: type === 'yes' ? 'Yes' : type === 'no' ? 'No' : undefined,
      sourceHandle: handleMap[side].source,
      targetHandle: handleMap[side].target,
    }
    set({
      nodes: [...state.nodes, newNode],
      edges: [...state.edges, edge],
      sequence,
      version: state.version + 1,
    })
    return { nodeId, edgeId }
  },

  createFrameFromNodes: (nodeIds) => {
    if (get().readOnly) return undefined
    const state = get()
    const idSet = new Set(nodeIds)
    const selected = state.nodes.filter((node) => idSet.has(node.id))
    if (!selected.length) return undefined
    const frameMap = new Map(state.frames.map((frame) => [frame.id, frame]))
    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (const node of selected) {
      const frame = node.parentId ? frameMap.get(node.parentId) : undefined
      const absX = (frame?.x ?? 0) + node.x
      const absY = (frame?.y ?? 0) + node.y
      const size = activityNodeSize(node)
      minX = Math.min(minX, absX)
      minY = Math.min(minY, absY)
      maxX = Math.max(maxX, absX + size.width)
      maxY = Math.max(maxY, absY + size.height)
    }
    if (!Number.isFinite(minX)) return undefined
    const sequence = state.sequence + 1
    const id = `frame-custom-${sequence}`
    const count =
      state.frames.filter((frame) => frame.id.startsWith('frame-custom-')).length + 1
    const draft: ActivityFrame = {
      id,
      title: `自定义 Frame ${count}`,
      description: '由选中节点创建',
      x: Math.round(minX - 32),
      y: Math.round(minY - 56),
      width: Math.max(380, Math.round(maxX - minX + 64)),
      height: Math.max(220, Math.round(maxY - minY + 88)),
    }
    const resolved = resolveFramePosition(
      [...state.frames, draft],
      id,
      { x: draft.x, y: draft.y },
    )
    const frame: ActivityFrame = { ...draft, ...resolved }
    const nodes = state.nodes.map((node) => {
      if (!idSet.has(node.id)) return node
      const oldFrame = node.parentId ? frameMap.get(node.parentId) : undefined
      const absX = (oldFrame?.x ?? 0) + node.x
      const absY = (oldFrame?.y ?? 0) + node.y
      return {
        ...node,
        parentId: id,
        x: absX - frame.x,
        y: absY - frame.y,
      }
    })
    set({
      frames: [...state.frames, frame],
      nodes,
      sequence,
      version: state.version + 1,
    })
    return id
  },

  removeNodeKeepingConnections: (id) => {
    if (get().readOnly) return
    const state = get()
    if (!state.nodes.some((node) => node.id === id)) return
    const incoming = state.edges.filter((edge) => edge.target === id)
    const outgoing = state.edges.filter((edge) => edge.source === id)
    const remaining = state.edges.filter(
      (edge) => edge.source !== id && edge.target !== id,
    )
    let sequence = state.sequence
    const nextEdges = [...remaining]
    if (incoming.length && outgoing.length) {
      const seen = new Set(
        remaining.map(
          (edge) =>
            `${edge.source}|${edge.sourceHandle ?? ''}|${edge.target}|${edge.targetHandle ?? ''}`,
        ),
      )
      for (const incomingEdge of incoming) {
        for (const outgoingEdge of outgoing) {
          if (incomingEdge.source === outgoingEdge.target) continue
          const sourceHandle = incomingEdge.sourceHandle
          const targetHandle = outgoingEdge.targetHandle
          const key = `${incomingEdge.source}|${sourceHandle ?? ''}|${outgoingEdge.target}|${targetHandle ?? ''}`
          if (seen.has(key)) continue
          seen.add(key)
          sequence += 1
          const type =
            incomingEdge.type !== 'flow' ? incomingEdge.type : outgoingEdge.type
          nextEdges.push({
            id: `activity-edge-${sequence}`,
            source: incomingEdge.source,
            target: outgoingEdge.target,
            type,
            label: incomingEdge.label ?? outgoingEdge.label,
            sourceHandle,
            targetHandle,
            route: incomingEdge.route ?? outgoingEdge.route,
          })
        }
      }
    }
    set({
      nodes: state.nodes.filter((node) => node.id !== id),
      edges: nextEdges,
      sequence,
      version: state.version + 1,
    })
  },

  reconnectEdge: (id, next) => {
    if (get().readOnly) return
    if (!next.source || !next.target || next.source === next.target) return
    set((state) => {
      const edge = state.edges.find((item) => item.id === id)
      if (!edge) return state
      if (
        !state.nodes.some((node) => node.id === next.source) ||
        !state.nodes.some((node) => node.id === next.target)
      ) {
        return state
      }
      const sourceHandle = next.sourceHandle ?? edge.sourceHandle
      const targetHandle = next.targetHandle ?? edge.targetHandle
      if (
        edge.source === next.source &&
        edge.target === next.target &&
        edge.sourceHandle === sourceHandle &&
        edge.targetHandle === targetHandle
      ) {
        return state
      }
      return {
        edges: state.edges.map((item) =>
          item.id === id
            ? {
                ...item,
                source: next.source,
                target: next.target,
                sourceHandle,
                targetHandle,
              }
            : item,
        ),
        version: state.version + 1,
      }
    })
  },
}))

useActivityStore.subscribe((state, previous) => {
  if (historySuppressed) return
  if (state.version === previous.version) return
  const entry = snapshotOf(previous)
  useActivityStore.setState({
    past: [...state.past, entry].slice(-HISTORY_LIMIT),
    future: [],
  })
})

export { FRAME_GAP }
