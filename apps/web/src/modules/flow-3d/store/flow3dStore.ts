import { create } from 'zustand'
import type { ActivityEdgeType } from '@/modules/activity'
import { FLOW3D_NODE_THEMES } from '../model/presets'
import {
  FLOW3D_MIN_FRAME_SIZE,
  FRAME_CLEARANCE,
  aabbIntersects,
  clampNodeSize,
  clampNodeToGrid,
  clampNumber,
  findFreeNodePosition,
  frameBounds,
  aabbContains,
  nodeBounds,
  nodesOverlap,
  resolveFrameMove,
  resolveNodePosition,
  type Vec3,
} from '../model/geometry'
import { sanitizeFlow3D } from '../model/sanitize'
import { serializeFlow3DDocument } from '../model/flow3dMapping'
import {
  DEFAULT_FLOW3D_GRID,
  DEFAULT_NODE_OPACITY,
  FLOW3D_FACES,
  MAX_NODE_OPACITY,
  MIN_NODE_OPACITY,
  defaultNodeSize,
  isFlow3DFace,
  isFlow3DPrimitive,
  oppositeFace,
  type Flow3DDocument,
  type Flow3DEdge,
  type Flow3DFace,
  type Flow3DFrame,
  type Flow3DGrid,
  type Flow3DNode,
  type Flow3DPrimitive,
  type Flow3DSelection,
  type Flow3DSnapshot,
} from '../model/types'

const HISTORY_LIMIT = 100

export interface Flow3DContextMenu {
  x: number
  y: number
  target: Flow3DSelection
}

export type Flow3DFocusTarget = Pick<Flow3DSelection, 'kind' | 'id'> & {
  kind: 'node' | 'frame'
}

function sameSelection(
  left: Flow3DSelection | null | undefined,
  right: Flow3DSelection | null | undefined,
): boolean {
  return Boolean(left && right && left.kind === right.kind && left.id === right.id)
}

const RESET_TRANSFORM_STATE = {
  moveEnabled: false,
  scaleEnabled: false,
  resizeEnabled: false,
  contextMenu: null,
} as const

function focusTargetExists(
  target: Flow3DFocusTarget | null,
  nodes: Flow3DNode[],
  frames: Flow3DFrame[],
): boolean {
  if (!target) return false
  if (target.kind === 'node') return nodes.some((node) => node.id === target.id)
  return frames.some((frame) => frame.id === target.id)
}

function isResizableNode(node: Flow3DNode): boolean {
  return (
    node.primitive === 'box' ||
    node.primitive === 'roundedBox' ||
    node.primitive === 'cylinder'
  )
}

function snapshotOf(state: Pick<Flow3DState, 'frames' | 'nodes' | 'edges' | 'sequence'>): Flow3DSnapshot {
  return {
    frames: state.frames,
    nodes: state.nodes,
    edges: state.edges,
    sequence: state.sequence,
  }
}

function nextId(
  prefix: string,
  sequence: number,
  existing: Set<string>,
): { id: string; sequence: number } {
  let next = sequence + 1
  let id = `${prefix}-${next}`
  while (existing.has(id)) {
    next += 1
    id = `${prefix}-${next}`
  }
  return { id, sequence: next }
}

function trimHistory(past: Flow3DSnapshot[]): Flow3DSnapshot[] {
  return past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past
}

function withHistory(state: Flow3DState) {
  return {
    past: trimHistory([...state.past, snapshotOf(state)]),
    future: [] as Flow3DSnapshot[],
  }
}

function removeNodeAndEdges(
  state: Pick<Flow3DState, 'nodes' | 'edges'>,
  nodeId: string,
): Pick<Flow3DState, 'nodes' | 'edges'> {
  return {
    nodes: state.nodes.filter((node) => node.id !== nodeId),
    edges: state.edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId),
  }
}

function fitNodeSize(
  node: Flow3DNode,
  size: Vec3,
  others: Flow3DNode[],
  grid: Flow3DGrid,
): Vec3 | null {
  let candidate = clampNodeSize(node.primitive, size, grid)
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const nextNode = clampNodeToGrid({ ...node, width: candidate[0], height: candidate[1], depth: candidate[2], x: node.x, y: node.y, z: node.z }, grid)
    if (
      nextNode.x === node.x &&
      nextNode.y === node.y &&
      nextNode.z === node.z &&
      !nodesOverlap(nextNode, [nextNode.x, nextNode.y, nextNode.z], others)
    ) {
      return [nextNode.width, nextNode.height, nextNode.depth]
    }
    candidate = clampNodeSize(
      node.primitive,
      [candidate[0] * 0.9, candidate[1] * 0.9, candidate[2] * 0.9],
      grid,
    )
  }
  return null
}

export interface Flow3DState {
  grid: Flow3DGrid
  frames: Flow3DFrame[]
  nodes: Flow3DNode[]
  edges: Flow3DEdge[]
  sequence: number
  version: number
  readOnly: boolean
  moveEnabled: boolean
  scaleEnabled: boolean
  resizeEnabled: boolean
  contextMenu: Flow3DContextMenu | null
  focusTarget: Flow3DFocusTarget | null
  appearanceOpen: boolean
  placementHint: string | null
  nodeOpacity: number
  selected: Flow3DSelection | null
  past: Flow3DSnapshot[]
  future: Flow3DSnapshot[]
  setReadOnly: (value: boolean) => void
  setMoveEnabled: (value: boolean) => void
  setScaleEnabled: (value: boolean) => void
  setResizeEnabled: (value: boolean) => void
  openContextMenu: (menu: Flow3DContextMenu) => void
  closeContextMenu: () => void
  toggleCameraFocus: (target: Flow3DFocusTarget) => void
  clearCameraFocus: () => void
  toggleAppearance: () => void
  closeAppearance: () => void
  setPlacementHint: (hint: string | null) => void
  select: (selection: Flow3DSelection | null) => void
  hydrate: (flow: Record<string, unknown>) => { repaired: boolean }
  addNode: (
    primitive: Flow3DPrimitive,
    position: Vec3,
    options?: { parentId?: string; theme?: string },
  ) => string | null
  addFrame: (position: Vec3, size?: Vec3, title?: string) => string | null
  moveNode: (id: string, position: Vec3) => void
  resizeNode: (id: string, size: Vec3) => void
  resizeNodeGeometry: (id: string, position: Vec3, size: Vec3) => void
  moveFrame: (id: string, position: Vec3) => void
  resizeFrameGeometry: (id: string, position: Vec3, size: Vec3) => void
  setNodeLabel: (id: string, label: string) => void
  setNodeTheme: (id: string, theme: string) => void
  setNodeOpacity: (opacity: number) => void
  setNodePrimitive: (id: string, primitive: Flow3DPrimitive) => void
  addEdge: (
    source: string,
    sourceHandle: Flow3DFace,
    target: string,
    targetHandle: Flow3DFace,
  ) => string | null
  setEdgeType: (id: string, type: ActivityEdgeType) => void
  deleteSelection: () => void
  undo: () => void
  redo: () => void
}

export const useFlow3DStore = create<Flow3DState>((set, get) => ({
  grid: { ...DEFAULT_FLOW3D_GRID, max: [...DEFAULT_FLOW3D_GRID.max] as [number, number, number] },
  frames: [],
  nodes: [],
  edges: [],
  sequence: 0,
  version: 0,
  readOnly: false,
  moveEnabled: false,
  scaleEnabled: false,
  resizeEnabled: false,
  contextMenu: null,
  focusTarget: null,
  appearanceOpen: false,
  placementHint: null,
  nodeOpacity: DEFAULT_NODE_OPACITY,
  selected: null,
  past: [],
  future: [],

  setReadOnly: (value) => set({ readOnly: value }),

  setMoveEnabled: (value) =>
    set((state) => {
      if (state.readOnly) return {}
      if (
        value &&
        state.selected?.kind !== 'node' &&
        state.selected?.kind !== 'frame'
      ) {
        return {}
      }
      return {
        moveEnabled: value,
        ...(value ? { scaleEnabled: false, resizeEnabled: false } : {}),
      }
    }),

  setScaleEnabled: (value) =>
    set((state) => {
      if (state.readOnly) return {}
      if (value && state.selected?.kind !== 'node') return {}
      return {
        scaleEnabled: value,
        ...(value ? { moveEnabled: false, resizeEnabled: false } : {}),
      }
    }),

  setResizeEnabled: (value) =>
    set((state) => {
      if (state.readOnly) return {}
      if (value) {
        if (state.selected?.kind === 'frame') {
          // Frames always support corner resizing.
        } else if (state.selected?.kind === 'node') {
          const node = state.nodes.find((item) => item.id === state.selected!.id)
          if (!node || !isResizableNode(node)) return {}
        } else {
          return {}
        }
      }
      return {
        resizeEnabled: value,
        ...(value ? { moveEnabled: false, scaleEnabled: false } : {}),
      }
    }),

  openContextMenu: (contextMenu) =>
    set((state) => {
      const same = sameSelection(state.selected, contextMenu.target)
      return {
        ...(same ? {} : RESET_TRANSFORM_STATE),
        contextMenu,
        selected: contextMenu.target,
      }
    }),

  closeContextMenu: () => set((state) => (state.contextMenu ? { contextMenu: null } : {})),

  toggleCameraFocus: (target) =>
    set((state) => {
      if (sameSelection(state.focusTarget, target)) {
        return { focusTarget: null }
      }
      return { focusTarget: { kind: target.kind, id: target.id } }
    }),

  clearCameraFocus: () => set({ focusTarget: null }),

  toggleAppearance: () =>
    set((state) => ({ appearanceOpen: !state.appearanceOpen })),

  closeAppearance: () =>
    set((state) => (state.appearanceOpen ? { appearanceOpen: false } : {})),

  setPlacementHint: (placementHint) => set({ placementHint }),

  select: (selected) =>
    set((state) => {
      const same = sameSelection(state.selected, selected)
      return {
        selected,
        contextMenu: null,
        ...(same ? {} : RESET_TRANSFORM_STATE),
      }
    }),

  hydrate: (flow) => {
    const { document, repaired } = sanitizeFlow3D(flow)
    let globalOpacity = get().nodeOpacity
    if (document.nodes.length) {
      const counts = new Map<number, { count: number; index: number }>()
      document.nodes.forEach((node, index) => {
        const value = clampNumber(
          node.opacity ?? DEFAULT_NODE_OPACITY,
          MIN_NODE_OPACITY,
          MAX_NODE_OPACITY,
        )
        const entry = counts.get(value) ?? { count: 0, index }
        entry.count += 1
        counts.set(value, entry)
      })
      let bestValue = DEFAULT_NODE_OPACITY
      let bestCount = -1
      let bestIndex = Number.POSITIVE_INFINITY
      for (const [value, entry] of counts) {
        if (entry.count > bestCount || (entry.count === bestCount && entry.index < bestIndex)) {
          bestValue = value
          bestCount = entry.count
          bestIndex = entry.index
        }
      }
      const legacyDefaultOpacity = 0.75
      const allLegacyDefault = document.nodes.every((node) => {
        const value = clampNumber(
          node.opacity ?? DEFAULT_NODE_OPACITY,
          MIN_NODE_OPACITY,
          MAX_NODE_OPACITY,
        )
        return Math.abs(value - legacyDefaultOpacity) < 0.001
      })
      globalOpacity = allLegacyDefault ? DEFAULT_NODE_OPACITY : bestValue
    }
    const nodes = document.nodes.map((node) => ({ ...node, opacity: globalOpacity }))
    set((state) => ({
      grid: document.grid,
      frames: document.frames,
      nodes,
      edges: document.edges,
      sequence: document.sequence,
      nodeOpacity: globalOpacity,
      version: state.version + 1,
      selected: null,
      ...RESET_TRANSFORM_STATE,
      focusTarget: null,
      appearanceOpen: false,
      placementHint: null,
      past: [],
      future: [],
    }))
    return { repaired }
  },

  addNode: (primitive, position, options = {}) => {
    const state = get()
    if (state.readOnly) return null
    const safePrimitive = isFlow3DPrimitive(primitive) ? primitive : 'box'
    const defaults = defaultNodeSize(safePrimitive)
    const ids = new Set(state.nodes.map((node) => node.id))
    const { id, sequence } = nextId('node', state.sequence, ids)
    const theme = options.theme && FLOW3D_NODE_THEMES.some((item) => item.id === options.theme)
      ? options.theme
      : 'blue'
    const parentFrame = options.parentId
      ? state.frames.find((frame) => frame.id === options.parentId)
      : undefined
    let node: Flow3DNode = {
      id,
      kind: 'action',
      label: `节点 ${sequence}`,
      x: position[0],
      y: position[1],
      z: position[2],
      width: defaults[0],
      height: defaults[1],
      depth: defaults[2],
      primitive: safePrimitive,
      opacity: state.nodeOpacity,
      theme,
      ...(parentFrame ? { parentId: parentFrame.id } : {}),
    }
    node = clampNodeToGrid(node, state.grid)
    const resolved = findFreeNodePosition(
      node,
      [node.x, node.y, node.z],
      state.nodes,
      state.grid,
    )
    node = { ...node, x: resolved[0], y: resolved[1], z: resolved[2] }
    if (parentFrame) {
      const inside = aabbContains(frameBounds(parentFrame), nodeBounds(node), 0.05)
      if (!inside) delete node.parentId
    }
    set({
      ...withHistory(state),
      nodes: [...state.nodes, node],
      sequence,
      version: state.version + 1,
      ...RESET_TRANSFORM_STATE,
      selected: { kind: 'node', id },
    })
    return id
  },

  addFrame: (position, size = [6, 4, 6], title) => {
    const state = get()
    if (state.readOnly) return null
    const ids = new Set(state.frames.map((frame) => frame.id))
    const { id, sequence } = nextId('frame', state.sequence, ids)
    const frame: Flow3DFrame = {
      id,
      title: title ?? `Frame ${sequence}`,
      description: '',
      x: position[0],
      y: position[1],
      z: position[2],
      width: Math.max(2, size[0]),
      height: Math.max(2, size[1]),
      depth: Math.max(2, size[2]),
    }
    const resolved = resolveFrameMove(
      frame,
      [frame.x, frame.y, frame.z],
      state.frames,
      state.nodes,
      state.grid,
    )
    const nextFrame: Flow3DFrame = {
      ...frame,
      x: resolved[0],
      y: resolved[1],
      z: resolved[2],
    }
    set({
      ...withHistory(state),
      frames: [...state.frames, nextFrame],
      sequence,
      version: state.version + 1,
      ...RESET_TRANSFORM_STATE,
      selected: { kind: 'frame', id },
    })
    return id
  },

  moveNode: (id, position) => {
    const state = get()
    if (state.readOnly) return
    const node = state.nodes.find((item) => item.id === id)
    if (!node) return
    const resolved = resolveNodePosition(
      node,
      [node.x, node.y, node.z],
      position,
      state.nodes,
      state.grid,
    )
    if (
      Math.abs(resolved[0] - node.x) < 0.0001 &&
      Math.abs(resolved[1] - node.y) < 0.0001 &&
      Math.abs(resolved[2] - node.z) < 0.0001
    ) {
      return
    }
    const candidate = { ...node, x: resolved[0], y: resolved[1], z: resolved[2] }
    let parentId = node.parentId
    if (parentId) {
      const frame = state.frames.find((item) => item.id === parentId)
      if (
        !frame ||
        !aabbContains(frameBounds(frame), nodeBounds(candidate), 0.05)
      ) {
        parentId = undefined
      }
    }
    if (!parentId) {
      const containing = state.frames.find((frame) =>
        aabbContains(frameBounds(frame), nodeBounds(candidate), 0.05),
      )
      if (containing) parentId = containing.id
    }
    set({
      ...withHistory(state),
      nodes: state.nodes.map((item) =>
        item.id === id
          ? { ...item, x: resolved[0], y: resolved[1], z: resolved[2], parentId }
          : item,
      ),
      version: state.version + 1,
    })
  },

  resizeNode: (id, size) => {
    const state = get()
    if (state.readOnly) return
    const node = state.nodes.find((item) => item.id === id)
    if (!node) return
    const others = state.nodes.filter((item) => item.id !== id)
    const fitted = fitNodeSize(node, size, others, state.grid)
    if (!fitted) return
    set({
      ...withHistory(state),
      nodes: state.nodes.map((item) =>
        item.id === id
          ? { ...item, width: fitted[0], height: fitted[1], depth: fitted[2] }
          : item,
      ),
      version: state.version + 1,
    })
  },

  resizeNodeGeometry: (id, position, size) => {
    const state = get()
    if (state.readOnly) return
    const node = state.nodes.find((item) => item.id === id)
    if (!node) return
    const fitted = clampNodeSize(node.primitive, size, state.grid)
    if (
      Math.abs(fitted[0] - node.width) < 0.0001 &&
      Math.abs(fitted[1] - node.height) < 0.0001 &&
      Math.abs(fitted[2] - node.depth) < 0.0001 &&
      Math.abs(position[0] - node.x) < 0.0001 &&
      Math.abs(position[1] - node.y) < 0.0001 &&
      Math.abs(position[2] - node.z) < 0.0001
    ) {
      return
    }
    let candidate = clampNodeToGrid(
      {
        ...node,
        x: position[0],
        y: position[1],
        z: position[2],
        width: fitted[0],
        height: fitted[1],
        depth: fitted[2],
      },
      state.grid,
    )
    const others = state.nodes.filter((item) => item.id !== id)
    if (nodesOverlap(candidate, [candidate.x, candidate.y, candidate.z], others)) {
      return
    }
    let parentId = node.parentId
    if (parentId) {
      const frame = state.frames.find((item) => item.id === parentId)
      if (!frame || !aabbContains(frameBounds(frame), nodeBounds(candidate), 0.05)) {
        parentId = undefined
      }
    }
    if (!parentId) {
      const containing = state.frames.find((frame) =>
        aabbContains(frameBounds(frame), nodeBounds(candidate), 0.05),
      )
      if (containing) parentId = containing.id
    }
    candidate = { ...candidate, parentId }
    set({
      ...withHistory(state),
      nodes: state.nodes.map((item) => (item.id === id ? candidate : item)),
      version: state.version + 1,
    })
  },

  moveFrame: (id, position) => {
    const state = get()
    if (state.readOnly) return
    const frame = state.frames.find((item) => item.id === id)
    if (!frame) return
    const resolved = resolveFrameMove(
      frame,
      position,
      state.frames,
      state.nodes,
      state.grid,
    )
    if (
      Math.abs(resolved[0] - frame.x) < 0.0001 &&
      Math.abs(resolved[1] - frame.y) < 0.0001 &&
      Math.abs(resolved[2] - frame.z) < 0.0001
    ) {
      return
    }
    const dx = resolved[0] - frame.x
    const dy = resolved[1] - frame.y
    const dz = resolved[2] - frame.z
    set({
      ...withHistory(state),
      frames: state.frames.map((item) =>
        item.id === id
          ? { ...item, x: resolved[0], y: resolved[1], z: resolved[2] }
          : item,
      ),
      nodes: state.nodes.map((node) =>
        node.parentId === id
          ? { ...node, x: node.x + dx, y: node.y + dy, z: node.z + dz }
          : node,
      ),
      version: state.version + 1,
    })
  },

  resizeFrameGeometry: (id, position, size) => {
    const state = get()
    if (state.readOnly) return
    const frame = state.frames.find((item) => item.id === id)
    if (!frame) return
    const bounds = {
      min: [-state.grid.max[0] / 2, 0, -state.grid.max[2] / 2] as Vec3,
      max: [state.grid.max[0] / 2, state.grid.max[1], state.grid.max[2] / 2] as Vec3,
    }
    const nextSize: Vec3 = [0, 0, 0]
    for (let index = 0; index < 3; index += 1) {
      const limit = Math.max(FLOW3D_MIN_FRAME_SIZE, state.grid.max[index]! - 0.5)
      nextSize[index] = clampNumber(
        size[index]!,
        FLOW3D_MIN_FRAME_SIZE,
        limit,
      )
    }
    const nextPosition: Vec3 = [
      clampNumber(position[0], bounds.min[0] + nextSize[0] / 2, bounds.max[0] - nextSize[0] / 2),
      clampNumber(position[1], bounds.min[1] + nextSize[1] / 2, bounds.max[1] - nextSize[1] / 2),
      clampNumber(position[2], bounds.min[2] + nextSize[2] / 2, bounds.max[2] - nextSize[2] / 2),
    ]
    if (
      Math.abs(nextSize[0] - frame.width) < 0.0001 &&
      Math.abs(nextSize[1] - frame.height) < 0.0001 &&
      Math.abs(nextSize[2] - frame.depth) < 0.0001 &&
      Math.abs(nextPosition[0] - frame.x) < 0.0001 &&
      Math.abs(nextPosition[1] - frame.y) < 0.0001 &&
      Math.abs(nextPosition[2] - frame.z) < 0.0001
    ) {
      return
    }
    const candidate: Flow3DFrame = {
      ...frame,
      x: nextPosition[0],
      y: nextPosition[1],
      z: nextPosition[2],
      width: nextSize[0],
      height: nextSize[1],
      depth: nextSize[2],
    }
    const candidateBounds = frameBounds(candidate)
    if (
      state.frames.some(
        (other) =>
          other.id !== id && aabbIntersects(candidateBounds, frameBounds(other), FRAME_CLEARANCE),
      )
    ) {
      return
    }
    set({
      ...withHistory(state),
      frames: state.frames.map((item) => (item.id === id ? candidate : item)),
      version: state.version + 1,
    })
  },

  setNodeLabel: (id, label) => {
    const state = get()
    if (state.readOnly) return
    const next = label.trim()
    if (!next) return
    const node = state.nodes.find((item) => item.id === id)
    if (!node || node.label === next) return
    set({
      ...withHistory(state),
      nodes: state.nodes.map((item) => (item.id === id ? { ...item, label: next } : item)),
      version: state.version + 1,
    })
  },

  setNodeTheme: (id, theme) => {
    const state = get()
    if (state.readOnly) return
    if (!FLOW3D_NODE_THEMES.some((item) => item.id === theme)) return
    const node = state.nodes.find((item) => item.id === id)
    if (!node || node.theme === theme) return
    set({
      ...withHistory(state),
      nodes: state.nodes.map((item) => (item.id === id ? { ...item, theme } : item)),
      version: state.version + 1,
    })
  },

  setNodeOpacity: (opacity) => {
    const state = get()
    if (state.readOnly) return
    const next = Math.round(
      clampNumber(opacity, MIN_NODE_OPACITY, MAX_NODE_OPACITY) * 100,
    ) / 100
    if (Math.abs(state.nodeOpacity - next) < 0.001) return
    const lastSnapshot = state.past[state.past.length - 1]
    const coalesce =
      Boolean(lastSnapshot) &&
      lastSnapshot!.frames === state.frames &&
      lastSnapshot!.edges === state.edges &&
      lastSnapshot!.nodes.length === state.nodes.length &&
      lastSnapshot!.nodes.every((oldNode, index) => {
        const currentNode = state.nodes[index]!
        if (oldNode.id !== currentNode.id) return false
        const keys = new Set([...Object.keys(oldNode), ...Object.keys(currentNode)])
        for (const key of keys) {
          if (key === 'opacity') continue
          if (oldNode[key] !== currentNode[key]) return false
        }
        return true
      })
    set({
      ...(coalesce ? { past: state.past, future: [] } : withHistory(state)),
      nodeOpacity: next,
      nodes: state.nodes.map((item) => ({ ...item, opacity: next })),
      version: state.version + 1,
    })
  },

  setNodePrimitive: (id, primitive) => {
    const state = get()
    if (state.readOnly) return
    if (!isFlow3DPrimitive(primitive)) return
    const node = state.nodes.find((item) => item.id === id)
    if (!node || node.primitive === primitive) return
    const others = state.nodes.filter((item) => item.id !== id)
    let size: Vec3
    if (primitive === 'box' || primitive === 'roundedBox') {
      size = [node.width, node.height, node.depth]
    } else if (primitive === 'cylinder') {
      const diameter = Math.max(node.width, node.depth)
      size = [diameter, node.height, diameter]
    } else {
      const uniform = Math.max(node.width, node.height, node.depth)
      size = [uniform, uniform, uniform]
    }
    const candidate = { ...node, primitive }
    const fitted = fitNodeSize(candidate, size, others, state.grid)
    if (!fitted) return
    const updated: Flow3DNode = {
      ...node,
      primitive,
      width: fitted[0],
      height: fitted[1],
      depth: fitted[2],
    }
    const clamped = clampNodeToGrid(updated, state.grid)
    set({
      ...withHistory(state),
      nodes: state.nodes.map((item) => (item.id === id ? clamped : item)),
      version: state.version + 1,
    })
  },

  addEdge: (source, sourceHandle, target, targetHandle) => {
    const state = get()
    if (state.readOnly) return null
    if (source === target) return null
    const sourceNode = state.nodes.find((item) => item.id === source)
    const targetNode = state.nodes.find((item) => item.id === target)
    if (!sourceNode || !targetNode) return null
    if (!isFlow3DFace(sourceHandle) || !isFlow3DFace(targetHandle)) return null
    const portOf = (node: Flow3DNode, face: Flow3DFace) => {
      if (!node.ports?.length) {
        return { face, direction: 'inout' as const, dataType: 'default' }
      }
      return node.ports.find((port) => port.face === face) ?? null
    }
    const sourcePort = portOf(sourceNode, sourceHandle)
    const targetPort = portOf(targetNode, targetHandle)
    if (!sourcePort || !targetPort) return null
    if (sourcePort.direction === 'in') return null
    if (targetPort.direction === 'out') return null
    if (sourcePort.dataType !== targetPort.dataType) return null
    if (state.edges.some((edge) =>
      edge.source === source &&
      edge.target === target &&
      edge.sourceHandle === sourceHandle &&
      edge.targetHandle === targetHandle,
    )) {
      return null
    }
    const ids = new Set(state.edges.map((edge) => edge.id))
    const { id, sequence } = nextId('edge', state.sequence, ids)
    const edge: Flow3DEdge = {
      id,
      source,
      target,
      sourceHandle,
      targetHandle,
      type: 'flow',
      edgeShape: 'line',
    }
    set({
      ...withHistory(state),
      edges: [...state.edges, edge],
      sequence,
      version: state.version + 1,
      ...RESET_TRANSFORM_STATE,
      selected: { kind: 'edge', id },
    })
    return id
  },

  setEdgeType: (id, type) => {
    const state = get()
    if (state.readOnly) return
    const edge = state.edges.find((item) => item.id === id)
    if (!edge || edge.type === type) return
    set({
      ...withHistory(state),
      edges: state.edges.map((item) => (item.id === id ? { ...item, type } : item)),
      version: state.version + 1,
    })
  },

  deleteSelection: () => {
    const state = get()
    if (state.readOnly || !state.selected) return
    const { selected } = state
    if (selected.kind === 'node') {
      const next = removeNodeAndEdges(state, selected.id)
      set({
        ...withHistory(state),
        ...next,
        version: state.version + 1,
        ...RESET_TRANSFORM_STATE,
        selected: null,
        ...(state.focusTarget?.kind === 'node' && state.focusTarget.id === selected.id
          ? { focusTarget: null }
          : {}),
      })
      return
    }
    if (selected.kind === 'edge') {
      set({
        ...withHistory(state),
        edges: state.edges.filter((edge) => edge.id !== selected.id),
        version: state.version + 1,
        ...RESET_TRANSFORM_STATE,
        selected: null,
      })
      return
    }
    set({
      ...withHistory(state),
      frames: state.frames.filter((frame) => frame.id !== selected.id),
      nodes: state.nodes.map((node) => {
        if (node.parentId !== selected.id) return node
        const { parentId: _parentId, ...rest } = node
        return rest as Flow3DNode
      }),
      version: state.version + 1,
      ...RESET_TRANSFORM_STATE,
      selected: null,
      ...(state.focusTarget?.kind === 'frame' && state.focusTarget.id === selected.id
        ? { focusTarget: null }
        : {}),
    })
  },

  undo: () => {
    const state = get()
    if (state.readOnly || state.past.length === 0) return
    const previous = state.past[state.past.length - 1]!
    set({
      ...previous,
      version: state.version + 1,
      past: state.past.slice(0, -1),
      future: [snapshotOf(state), ...state.future].slice(0, HISTORY_LIMIT),
      selected: null,
      ...RESET_TRANSFORM_STATE,
      focusTarget: focusTargetExists(state.focusTarget, previous.nodes, previous.frames)
        ? state.focusTarget
        : null,
    })
  },

  redo: () => {
    const state = get()
    if (state.readOnly || state.future.length === 0) return
    const next = state.future[0]!
    set({
      ...next,
      version: state.version + 1,
      past: trimHistory([...state.past, snapshotOf(state)]),
      future: state.future.slice(1),
      selected: null,
      ...RESET_TRANSFORM_STATE,
      focusTarget: focusTargetExists(state.focusTarget, next.nodes, next.frames)
        ? state.focusTarget
        : null,
    })
  },
}))

export function buildFlow3DDocument(
  state: Pick<Flow3DState, 'grid' | 'frames' | 'nodes' | 'edges' | 'sequence'>,
  base?: Record<string, unknown>,
  dimension: '2d' | '3d' = '3d',
): Flow3DDocument & Record<string, unknown> {
  return serializeFlow3DDocument(
    {
      grid: state.grid,
      frames: state.frames,
      nodes: state.nodes,
      edges: state.edges,
      sequence: state.sequence,
    },
    base,
    dimension,
  )
}

// Keep face helper used by scene/store consumers from being tree-shaken away
// in tests that only import the store.
export { FLOW3D_FACES, oppositeFace }
