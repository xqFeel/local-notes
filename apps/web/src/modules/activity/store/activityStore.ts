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

export type ActivityEdgeRoute = 'rounded' | 'orthogonal' | 'bezier' | 'straight'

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
  past: FlowSnapshot[]
  future: FlowSnapshot[]
  hydrate: (snapshot: FlowSnapshot) => boolean
  undo: () => void
  redo: () => void
  addFrame: (rect: FrameRect) => string
  removeFrame: (id: string) => void
  addNode: (
    kind: ActivityNodeKind,
    label: string,
    parentId: string | undefined,
    x: number,
    y: number,
    shape?: ActivityShape,
    termRef?: TermRef,
  ) => string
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
    nodes?: Array<{ id: string; x: number; y: number }>
  }) => void
  removeEntities: (input: {
    nodeIds?: string[]
    edgeIds?: string[]
    frameIds?: string[]
  }) => void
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
  past: [],
  future: [],

  hydrate: (snapshot) => {
    const layout = normalizeFrameLayout(snapshot.frames)
    historySuppressed = true
    set((state) => ({
      frames: layout.frames.map((frame) => ({ ...frame })),
      nodes: snapshot.nodes.map((node) => ({
        ...node,
        tabs: node.tabs?.map((tab) => ({ ...tab })),
        termRef: node.termRef ? { ...node.termRef } : undefined,
      })),
      edges: snapshot.edges.map((edge) => ({ ...edge })),
      sequence: snapshot.sequence,
      past: [],
      future: [],
      version: state.version + 1,
    }))
    historySuppressed = false
    return layout.changed
  },

  undo: () => {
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
    set({
      frames: [...state.frames, frame],
      sequence,
      version: state.version + 1,
    })
    return id
  },

  removeFrame: (id) => {
    get().removeEntities({ frameIds: [id] })
  },

  addNode: (kind, label, parentId, x, y, shape, termRef) => {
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
    set((state) => {
      const target = state.nodes.find((node) => node.id === id)
      if (!target) return state
      const width = Math.max(80, Math.round(next.width))
      const height = Math.max(36, Math.round(next.height))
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
    const state = get()
    const target = state.nodes.find((node) => node.id === id)
    if (!target || target.termRef) return undefined
    const tabs = target.tabs ?? []
    let index = 1
    while (tabs.some((tab) => tab.id === `tab-${index}`)) index += 1
    const tabId = `tab-${index}`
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
    get().removeEntities({ nodeIds: [id] })
  },

  moveEntities: ({ frames: frameUpdates = [], nodes: nodeUpdates = [] }) => {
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
          if (node.x === update.x && node.y === update.y) return node
          changed = true
          return { ...node, x: update.x, y: update.y }
        })
      }

      if (!changed) return state
      return { frames, nodes, version: state.version + 1 }
    })
  },

  removeEntities: ({ nodeIds = [], edgeIds = [], frameIds = [] }) => {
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
      for (const node of state.nodes) {
        if (node.parentId && framesById.has(node.parentId)) {
          protectedNodeIds.add(node.id)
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
    if (source === target) return
    const state = get()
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
    get().removeEntities({ edgeIds: [id] })
  },

  setEdgeType: (id, type) => {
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

  reconnectEdge: (id, next) => {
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
