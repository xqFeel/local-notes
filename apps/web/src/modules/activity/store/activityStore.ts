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
  addFrame: (rect: FrameRect) => string
  removeFrame: (id: string) => void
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
  renameFrame: (id: string, title: string) => void
  finishFrameDrag: (id: string, next: { x: number; y: number }) => void
  resizeFrame: (id: string, next: FrameRect) => void
}

function framesTooClose(a: FrameRect, b: FrameRect): boolean {
  return (
    a.x < b.x + b.width + FRAME_GAP &&
    a.x + a.width + FRAME_GAP > b.x &&
    a.y < b.y + b.height + FRAME_GAP &&
    a.y + a.height + FRAME_GAP > b.y
  )
}

/**
 * Keep the dragged frame at least FRAME_GAP away from every other frame in all
 * directions. Other frames stay put so frames can be arranged either
 * vertically or horizontally; the dragged frame resolves to the nearest side.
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
  let x = next.x
  let y = next.y

  for (let iteration = 0; iteration < 12; iteration += 1) {
    const rect: FrameRect = { x, y, width: frame.width, height: frame.height }
    const conflict = others.find((other) => framesTooClose(rect, other))
    if (!conflict) break

    const candidates = [
      { x: conflict.x + conflict.width + FRAME_GAP, y },
      { x: conflict.x - FRAME_GAP - frame.width, y },
      { x, y: conflict.y + conflict.height + FRAME_GAP },
      { x, y: conflict.y - FRAME_GAP - frame.height },
    ]
    const distance = (candidate: { x: number; y: number }) =>
      (candidate.x - origin.x) ** 2 + (candidate.y - origin.y) ** 2
    const best = candidates.reduce((left, right) =>
      distance(left) <= distance(right) ? left : right,
    )
    x = best.x
    y = best.y
  }
  return { x, y }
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
    set((state) => {
      const frame = state.frames.find((item) => item.id === id)
      if (!frame) return state
      return {
        frames: state.frames.filter((item) => item.id !== id),
        nodes: state.nodes.map((node) =>
          node.parentId === id
            ? {
                ...node,
                parentId: undefined,
                x: node.x + frame.x,
                y: node.y + frame.y,
              }
            : node,
        ),
        version: state.version + 1,
      }
    })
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

  renameFrame: (id, title) => {
    set((state) => ({
      frames: state.frames.map((frame) =>
        frame.id === id ? { ...frame, title } : frame,
      ),
      version: state.version + 1,
    }))
  },

  finishFrameDrag: (id, next) => {
    set((state) => {
      const frame = state.frames.find((item) => item.id === id)
      if (!frame) return state
      const resolved = resolveFramePosition(state.frames, id, next)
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
