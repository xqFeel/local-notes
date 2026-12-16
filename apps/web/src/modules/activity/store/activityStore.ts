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

export function activityNodeSize(node: Pick<ActivityNode, 'kind' | 'shape'>): {
  width: number
  height: number
} {
  const shape = node.shape ?? defaultActivityShape(node.kind)
  if (shape === 'circle') return { width: 120, height: 120 }
  if (shape === 'diamond') return { width: 150, height: 92 }
  return { width: 190, height: 54 }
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

export interface ActivityNode {
  id: string
  kind: ActivityNodeKind
  label: string
  x: number
  y: number
  parentId?: string
  shape?: ActivityShape
  details?: ActivityDetails
}

export interface ActivityEdge {
  id: string
  source: string
  target: string
  type: ActivityEdgeType
  label?: string
  sourceHandle?: string
  targetHandle?: string
}

export const ACTIVITY_FRAMES: ActivityFrame[] = [
  {
    id: 'frame-entry',
    title: '页面进入',
    description: '公共流程 + 预留补充区域：路由进入、登录态、权限、重定向',
    x: 0,
    y: 0,
    width: 520,
    height: 340,
  },
  {
    id: 'frame-interaction',
    title: '用户操作',
    description: '公共流程 + 预留补充区域：输入、点击、校验、提交、loading',
    x: 0,
    y: 380,
    width: 520,
    height: 320,
  },
  {
    id: 'frame-result',
    title: '请求结果',
    description: '公共流程 + 预留补充区域：成功、业务错误、网络错误、重试',
    x: 0,
    y: 740,
    width: 520,
    height: 360,
  },
  {
    id: 'frame-handle',
    title: '结果处理',
    description: '公共流程 + 预留补充区域：更新状态、反馈、会话、跳转',
    x: 0,
    y: 1140,
    width: 520,
    height: 260,
  },
]

const FRAME_GAP = 24

function defaultFrames(): ActivityFrame[] {
  return ACTIVITY_FRAMES.map((frame) => ({ ...frame }))
}

function commonFlowNodes(): ActivityNode[] {
  return [
    {
      id: 'common-start',
      kind: 'ui',
      label: '页面进入',
      x: 30,
      y: 70,
      parentId: 'frame-entry',
    },
    {
      id: 'common-access',
      kind: 'decision',
      label: '访问条件 / 登录态通过?',
      x: 50,
      y: 150,
      parentId: 'frame-entry',
    },
    {
      id: 'common-redirect',
      kind: 'action',
      label: '拦截 / 重定向',
      x: 280,
      y: 150,
      parentId: 'frame-entry',
    },
    {
      id: 'common-render',
      kind: 'ui',
      label: '渲染页面',
      x: 30,
      y: 240,
      parentId: 'frame-entry',
    },
    {
      id: 'common-interaction',
      kind: 'action',
      label: '用户操作 / 交互',
      x: 30,
      y: 70,
      parentId: 'frame-interaction',
    },
    {
      id: 'common-loading',
      kind: 'action',
      label: 'loading',
      x: 30,
      y: 170,
      parentId: 'frame-interaction',
    },
    {
      id: 'common-result',
      kind: 'decision',
      label: '请求结果',
      x: 50,
      y: 70,
      parentId: 'frame-result',
    },
    {
      id: 'common-business',
      kind: 'action',
      label: '业务错误 / 提示 / 重试',
      x: 280,
      y: 70,
      parentId: 'frame-result',
    },
    {
      id: 'common-network',
      kind: 'action',
      label: '网络错误 / 超时 / 降级',
      x: 280,
      y: 180,
      parentId: 'frame-result',
    },
    {
      id: 'common-handle',
      kind: 'result',
      label: '结果处理 / 状态更新 / 反馈 / 跳转',
      x: 30,
      y: 90,
      parentId: 'frame-handle',
    },
  ]
}

function commonFlowEdges(): ActivityEdge[] {
  return [
    { id: 'common-e1', source: 'common-start', target: 'common-access', type: 'flow' },
    {
      id: 'common-e2',
      source: 'common-access',
      target: 'common-render',
      type: 'yes',
      label: 'Yes',
      sourceHandle: 'yes',
    },
    {
      id: 'common-e3',
      source: 'common-access',
      target: 'common-redirect',
      type: 'no',
      label: 'No',
      sourceHandle: 'no',
    },
    { id: 'common-e4', source: 'common-render', target: 'common-interaction', type: 'flow' },
    { id: 'common-e5', source: 'common-interaction', target: 'common-loading', type: 'flow' },
    { id: 'common-e6', source: 'common-loading', target: 'common-result', type: 'flow' },
    {
      id: 'common-e7',
      source: 'common-result',
      target: 'common-handle',
      type: 'yes',
      label: '成功',
      sourceHandle: 'yes',
    },
    {
      id: 'common-e8',
      source: 'common-result',
      target: 'common-business',
      type: 'no',
      label: '业务错误',
      sourceHandle: 'no',
    },
    {
      id: 'common-e9',
      source: 'common-result',
      target: 'common-network',
      type: 'error',
      label: '网络错误',
      sourceHandle: 'no',
    },
    {
      id: 'common-e10',
      source: 'common-business',
      target: 'common-interaction',
      type: 'error',
      label: '重试',
    },
    {
      id: 'common-e11',
      source: 'common-network',
      target: 'common-loading',
      type: 'error',
      label: '重试 / 降级',
    },
  ]
}

export interface FrameRect {
  x: number
  y: number
  width: number
  height: number
}

interface ActivityState {
  pageName: string
  frames: ActivityFrame[]
  nodes: ActivityNode[]
  edges: ActivityEdge[]
  sequence: number
  version: number
  loadCommonFlow: (pageName: string) => void
  addFrame: (x?: number, y?: number) => string
  addNode: (
    kind: ActivityNodeKind,
    label: string,
    parentId: string | undefined,
    x: number,
    y: number,
    shape?: ActivityShape,
  ) => string
  renameNode: (id: string, label: string) => void
  setNodePosition: (id: string, x: number, y: number) => void
  removeNode: (id: string) => void
  addEdge: (
    source: string,
    target: string,
    type: ActivityEdgeType,
    sourceHandle?: string,
    targetHandle?: string,
  ) => void
  removeEdge: (id: string) => void
  setEdgeType: (id: string, type: ActivityEdgeType) => void
  setEdgeLabel: (id: string, label: string) => void
  finishFrameDrag: (id: string, next: { x: number; y: number }, start: FrameRect) => void
  resizeFrame: (id: string, next: FrameRect) => void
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

  return frames.map((other) => {
    if (other.id === frame.id) {
      return { ...other, ...next }
    }
    let x = other.x
    let y = other.y
    const horizontalOverlap =
      other.x < old.x + old.width && other.x + other.width > old.x
    const verticalOverlap =
      other.y < old.y + old.height && other.y + other.height > old.y

    if (other.y >= old.y + old.height && horizontalOverlap) {
      y += dy + dh
    } else if (other.y + other.height <= old.y && horizontalOverlap) {
      y += dy
    }

    if (other.x >= old.x + old.width && verticalOverlap) {
      x += dx + dw
    } else if (other.x + other.width <= old.x && verticalOverlap) {
      x += dx
    }
    return x === other.x && y === other.y ? other : { ...other, x, y }
  })
}

function shiftFramesOnMove(
  frames: ActivityFrame[],
  frame: ActivityFrame,
  next: { x: number; y: number },
  start: FrameRect,
): ActivityFrame[] {
  const dx = next.x - start.x
  const dy = next.y - start.y

  return frames.map((other) => {
    if (other.id === frame.id) {
      return { ...other, x: next.x, y: next.y }
    }
    let x = other.x
    let y = other.y
    const horizontalOverlap =
      other.x < start.x + start.width && other.x + other.width > start.x
    const verticalOverlap =
      other.y < start.y + start.height && other.y + other.height > start.y

    if (dy > 0 && other.y >= start.y + start.height && horizontalOverlap) {
      y += dy
    } else if (
      dy < 0 &&
      other.y + other.height <= start.y &&
      horizontalOverlap
    ) {
      y += dy
    }

    if (dx > 0 && other.x >= start.x + start.width && verticalOverlap) {
      x += dx
    } else if (
      dx < 0 &&
      other.x + other.width <= start.x &&
      verticalOverlap
    ) {
      x += dx
    }
    return x === other.x && y === other.y ? other : { ...other, x, y }
  })
}

export const useActivityStore = create<ActivityState>((set, get) => ({
  pageName: '登录',
  frames: defaultFrames(),
  nodes: commonFlowNodes(),
  edges: commonFlowEdges(),
  sequence: 0,
  version: 0,

  loadCommonFlow: (pageName) => {
    set((state) => ({
      pageName,
      frames: defaultFrames(),
      nodes: commonFlowNodes(),
      edges: commonFlowEdges(),
      sequence: 0,
      version: state.version + 1,
    }))
  },

  addFrame: (x = 0, y) => {
    const state = get()
    const sequence = state.sequence + 1
    const id = `frame-custom-${sequence}`
    const bottom = state.frames.reduce(
      (max, frame) => Math.max(max, frame.y + frame.height),
      0,
    )
    const count =
      state.frames.filter((frame) => frame.id.startsWith('frame-custom-')).length + 1
    const frame: ActivityFrame = {
      id,
      title: `自定义 Frame ${count}`,
      description: '手动添加的补充区域：放置本页补充节点',
      x,
      y: y ?? bottom + 40,
      width: 520,
      height: 260,
    }
    set({
      frames: [...state.frames, frame],
      sequence,
      version: state.version + 1,
    })
    return id
  },

  addNode: (kind, label, parentId, x, y, shape) => {
    const state = get()
    const sequence = state.sequence + 1
    const id = `activity-${sequence}`
    set({
      nodes: [...state.nodes, { id, kind, label, x, y, parentId, shape }],
      sequence,
      version: state.version + 1,
    })
    return id
  },

  renameNode: (id, label) => {
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === id ? { ...node, label } : node,
      ),
      version: state.version + 1,
    }))
  },

  setNodePosition: (id, x, y) => {
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === id && (node.x !== x || node.y !== y) ? { ...node, x, y } : node,
      ),
    }))
  },

  removeNode: (id) => {
    set((state) => ({
      nodes: state.nodes.filter((node) => node.id !== id),
      edges: state.edges.filter(
        (edge) => edge.source !== id && edge.target !== id,
      ),
      version: state.version + 1,
    }))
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
    set((state) => ({
      edges: state.edges.filter((edge) => edge.id !== id),
      version: state.version + 1,
    }))
  },

  setEdgeType: (id, type) => {
    set((state) => ({
      edges: state.edges.map((edge) =>
        edge.id === id ? { ...edge, type } : edge,
      ),
      version: state.version + 1,
    }))
  },

  setEdgeLabel: (id, label) => {
    const next = label.trim() || undefined
    set((state) => ({
      edges: state.edges.map((edge) =>
        edge.id === id ? { ...edge, label: next } : edge,
      ),
      version: state.version + 1,
    }))
  },

  finishFrameDrag: (id, next, start) => {
    set((state) => {
      const frame = state.frames.find((item) => item.id === id)
      if (!frame) return state
      return {
        frames: shiftFramesOnMove(state.frames, frame, next, start),
        version: state.version + 1,
      }
    })
  },

  resizeFrame: (id, next) => {
    set((state) => {
      const frame = state.frames.find((item) => item.id === id)
      if (!frame) return state
      return {
        frames: shiftFramesOnResize(state.frames, frame, next),
        version: state.version + 1,
      }
    })
  },
}))

export { FRAME_GAP }
