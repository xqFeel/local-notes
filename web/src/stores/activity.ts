import { defineStore } from 'pinia'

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

export type ActivityShape =
  | 'rect'
  | 'rounded'
  | 'circle'
  | 'diamond'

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
  node: Pick<ActivityNode, 'kind' | 'shape'>,
): { width: number; height: number } {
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

export const useActivityStore = defineStore('activity', {
  state: () => ({
    pageName: '登录',
    frames: defaultFrames(),
    nodes: commonFlowNodes(),
    edges: commonFlowEdges(),
    sequence: 0,
    version: 0,
  }),
  actions: {
    loadCommonFlow(pageName: string) {
      this.pageName = pageName
      this.frames = defaultFrames()
      this.nodes = commonFlowNodes()
      this.edges = commonFlowEdges()
      this.sequence = 0
      this.version += 1
    },
    resetCommonFlow() {
      this.frames = defaultFrames()
      this.nodes = commonFlowNodes()
      this.edges = commonFlowEdges()
      this.sequence = 0
      this.version += 1
    },
    addFrame(x = 0, y?: number) {
      this.sequence += 1
      const id = `frame-custom-${this.sequence}`
      const bottom = this.frames.reduce(
        (max, frame) => Math.max(max, frame.y + frame.height),
        0,
      )
      const count =
        this.frames.filter((frame) => frame.id.startsWith('frame-custom-'))
          .length + 1
      this.frames.push({
        id,
        title: `自定义 Frame ${count}`,
        description: '手动添加的补充区域：放置本页补充节点',
        x,
        y: y ?? bottom + 40,
        width: 520,
        height: 260,
      })
      this.version += 1
      return id
    },
    addNode(
      kind: ActivityNodeKind,
      label: string,
      parentId: string | undefined,
      x: number,
      y: number,
      shape?: ActivityShape,
    ) {
      this.sequence += 1
      const id = `activity-${this.sequence}`
      this.nodes.push({ id, kind, label, x, y, parentId, shape })
      this.version += 1
      return id
    },
    renameNode(id: string, label: string) {
      const node = this.nodes.find((item) => item.id === id)
      if (!node) return
      node.label = label
      this.version += 1
    },
    setNodePosition(id: string, x: number, y: number) {
      const node = this.nodes.find((item) => item.id === id)
      if (!node) return
      node.x = x
      node.y = y
    },
    addEdge(
      source: string,
      target: string,
      type: ActivityEdgeType,
      sourceHandle?: string,
      targetHandle?: string,
    ) {
      if (source === target) return
      this.sequence += 1
      this.edges.push({
        id: `activity-edge-${this.sequence}`,
        source,
        target,
        type,
        label: type === 'yes' ? 'Yes' : type === 'no' ? 'No' : undefined,
        sourceHandle,
        targetHandle,
      })
      this.version += 1
    },
    removeNode(id: string) {
      this.nodes = this.nodes.filter((node) => node.id !== id)
      this.edges = this.edges.filter(
        (edge) => edge.source !== id && edge.target !== id,
      )
      this.version += 1
    },
    removeEdge(id: string) {
      this.edges = this.edges.filter((edge) => edge.id !== id)
      this.version += 1
    },
    setEdgeType(id: string, type: ActivityEdgeType) {
      const edge = this.edges.find((item) => item.id === id)
      if (!edge) return
      edge.type = type
      this.version += 1
    },
    setEdgeLabel(id: string, label: string) {
      const edge = this.edges.find((item) => item.id === id)
      if (!edge) return
      edge.label = label.trim() || undefined
      this.version += 1
    },
  },
})
