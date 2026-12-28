import { ApiError } from '../errors'

export const FLOW_SUFFIX = '.flow.json'
export const FLOW_KIND = 'local-notes.flow'
export const FLOW_SCHEMA_VERSION = 1
export const FLOW_TEMPLATE_KIND = 'local-notes.flow-template'
// Files created before the project rename keep working; reads normalize them.
const LEGACY_FLOW_KIND = ['custom', 'notes'].join('-') + '.flow'

const FLOW_DIMENSIONS = new Set(['2d', '3d'])
const FLOW3D_PRIMITIVES = new Set(['box', 'roundedBox', 'sphere', 'cylinder', 'octahedron'])
const FLOW3D_FACES = new Set(['+x', '-x', '+y', '-y', '+z', '-z'])
const FLOW3D_EDGE_SHAPES = new Set(['line', 'pipe'])

export function isFlowName(name: string): boolean {
  return name.toLowerCase().endsWith(FLOW_SUFFIX)
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function positiveNumber(value: unknown): value is number {
  return finiteNumber(value) && value > 0
}

function isTriple(value: unknown, positive = false): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => (positive ? positiveNumber(item) : finiteNumber(item)))
  )
}

function invalid3d(message: string): never {
  throw new ApiError(400, 'BAD_REQUEST', message)
}

function validateSpace3D(
  value: unknown,
  label: string,
  options: { allowPrimitive?: boolean; allowPorts?: boolean } = {},
): Record<string, unknown> | null {
  if (value === undefined) return null
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    invalid3d(`${label} 的 space3d 必须为对象`)
  }
  const space = value as Record<string, unknown>
  if (!isTriple(space.position)) invalid3d(`${label} 的 space3d.position 必须为三维数值数组`)
  if (!isTriple(space.size, true)) invalid3d(`${label} 的 space3d.size 必须为三个正数`)
  if (options.allowPrimitive && space.primitive !== undefined && !FLOW3D_PRIMITIVES.has(String(space.primitive))) {
    invalid3d(`${label} 的 space3d.primitive 必须为 box/roundedBox/sphere/cylinder/octahedron`)
  }
  if (options.allowPorts && space.ports !== undefined) {
    if (!Array.isArray(space.ports)) invalid3d(`${label} 的 ports 必须为列表`)
    for (const port of space.ports) {
      if (!port || typeof port !== 'object' || Array.isArray(port)) {
        invalid3d('3D 端口必须为对象')
      }
      const entry = port as Record<string, unknown>
      if (!FLOW3D_FACES.has(String(entry.face))) invalid3d('3D 端口的 face 不合法')
      if (
        entry.direction !== undefined &&
        !['in', 'out', 'inout'].includes(String(entry.direction))
      ) {
        invalid3d('3D 端口的 direction 不合法')
      }
    }
  }
  return space
}

function validateFlow3d(record: Record<string, unknown>): void {
  const frames = record.frames as Record<string, unknown>[]
  const nodes = record.nodes as Record<string, unknown>[]
  const edges = record.edges as Record<string, unknown>[]
  const frameIds = new Set<string>()
  const nodeIds = new Set<string>()

  for (const frame of frames) {
    if (!frame || typeof frame !== 'object' || Array.isArray(frame)) {
      invalid3d('流程文件的 3D Frame 必须为对象')
    }
    const item = frame as Record<string, unknown>
    if (typeof item.id !== 'string' || !item.id) invalid3d('3D Frame 缺少 id')
    if (frameIds.has(item.id)) invalid3d(`重复的 Frame id：${item.id}`)
    frameIds.add(item.id)
    const space = validateSpace3D(item.space3d, '3D Frame')
    if (space) continue
    // Legacy flat 3D fields.
    for (const key of ['x', 'y', 'z']) {
      if (item[key] !== undefined && !finiteNumber(item[key])) {
        invalid3d(`3D Frame 的 ${key} 必须为有限数字`)
      }
    }
    for (const key of ['width', 'height', 'depth']) {
      if (!positiveNumber(item[key])) {
        invalid3d(`3D Frame 缺少合法尺寸：${key}`)
      }
    }
  }

  for (const node of nodes) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) {
      invalid3d('流程文件的 3D 节点必须为对象')
    }
    const item = node as Record<string, unknown>
    if (typeof item.id !== 'string' || !item.id) invalid3d('3D 节点缺少 id')
    if (nodeIds.has(item.id)) invalid3d(`重复的节点 id：${item.id}`)
    nodeIds.add(item.id)
    if (item.label !== undefined && typeof item.label !== 'string') {
      invalid3d('3D 节点的 label 必须为字符串')
    }
    if (item.parentId !== undefined && item.parentId !== null) {
      if (typeof item.parentId !== 'string' || !frameIds.has(item.parentId)) {
        invalid3d('3D 节点的 parentId 必须指向存在的 Frame')
      }
    }
    const space = validateSpace3D(item.space3d, '3D 节点', {
      allowPrimitive: true,
      allowPorts: true,
    })
    if (space) {
      if (
        space.opacity !== undefined &&
        (!finiteNumber(space.opacity) || space.opacity < 0.05 || space.opacity > 1)
      ) {
        invalid3d('3D 节点的 space3d.opacity 必须在 0.05 到 1 之间')
      }
      if (item.ports !== undefined) validateSpace3D({ position: [0, 0, 0], size: [1, 1, 1], ports: item.ports }, '3D 节点', { allowPorts: true })
      continue
    }
    // Legacy flat 3D fields.
    for (const key of ['x', 'y', 'z']) {
      if (!finiteNumber(item[key])) invalid3d(`3D 节点的 ${key} 必须为有限数字`)
    }
    for (const key of ['width', 'height', 'depth']) {
      if (!positiveNumber(item[key])) {
        invalid3d(`3D 节点缺少合法尺寸：${key}`)
      }
    }
    if (!FLOW3D_PRIMITIVES.has(String(item.primitive ?? 'box'))) {
      invalid3d('3D 节点的 primitive 必须为 box/roundedBox/sphere/cylinder/octahedron')
    }
    if (
      item.opacity !== undefined &&
      (!finiteNumber(item.opacity) || item.opacity < 0.05 || item.opacity > 1)
    ) {
      invalid3d('3D 节点的 opacity 必须在 0.05 到 1 之间')
    }
    if (item.ports !== undefined) {
      if (!Array.isArray(item.ports)) invalid3d('3D 节点的 ports 必须为列表')
      for (const port of item.ports) {
        if (!port || typeof port !== 'object' || Array.isArray(port)) {
          invalid3d('3D 端口必须为对象')
        }
        const entry = port as Record<string, unknown>
        if (!FLOW3D_FACES.has(String(entry.face))) invalid3d('3D 端口的 face 不合法')
        if (
          entry.direction !== undefined &&
          !['in', 'out', 'inout'].includes(String(entry.direction))
        ) {
          invalid3d('3D 端口的 direction 不合法')
        }
      }
    }
  }

  for (const edge of edges) {
    if (!edge || typeof edge !== 'object' || Array.isArray(edge)) {
      invalid3d('流程文件的 3D 连线必须为对象')
    }
    const item = edge as Record<string, unknown>
    if (typeof item.id !== 'string' || !item.id) invalid3d('3D 连线缺少 id')
    if (typeof item.source !== 'string' || !nodeIds.has(item.source)) {
      invalid3d('3D 连线的 source 必须指向存在的节点')
    }
    if (typeof item.target !== 'string' || !nodeIds.has(item.target)) {
      invalid3d('3D 连线的 target 必须指向存在的节点')
    }
    const space = item.space3d
    if (space !== undefined) {
      if (!space || typeof space !== 'object' || Array.isArray(space)) {
        invalid3d('3D 连线的 space3d 必须为对象')
      }
      const data = space as Record<string, unknown>
      for (const key of ['sourceHandle', 'targetHandle']) {
        if (!FLOW3D_FACES.has(String(data[key]))) invalid3d(`3D 连线的 ${key} 不合法`)
      }
      if (data.edgeShape !== undefined && !FLOW3D_EDGE_SHAPES.has(String(data.edgeShape))) {
        invalid3d('3D 连线的 edgeShape 必须为 line 或 pipe')
      }
      if (data.waypoints !== undefined) {
        if (!Array.isArray(data.waypoints)) invalid3d('3D 连线的 waypoints 必须为列表')
        for (const point of data.waypoints) {
          if (!isTriple(point)) invalid3d('3D 连线的 waypoints 必须为三维数值数组')
        }
      }
      continue
    }
    // Legacy flat 3D fields.
    for (const key of ['sourceHandle', 'targetHandle']) {
      if (item[key] !== undefined && !FLOW3D_FACES.has(String(item[key]))) {
        invalid3d(`3D 连线的 ${key} 不合法`)
      }
    }
    if (item.edgeShape !== undefined && !FLOW3D_EDGE_SHAPES.has(String(item.edgeShape))) {
      invalid3d('3D 连线的 edgeShape 必须为 line 或 pipe')
    }
    if (item.waypoints !== undefined) {
      if (!Array.isArray(item.waypoints)) invalid3d('3D 连线的 waypoints 必须为列表')
      for (const point of item.waypoints) {
        if (!isTriple(point)) invalid3d('3D 连线的 waypoints 必须为三维数值数组')
      }
    }
  }
}

export function validateFlow(flow: unknown): Record<string, unknown> {
  if (!flow || typeof flow !== 'object' || Array.isArray(flow)) {
    throw new ApiError(400, 'BAD_REQUEST', '流程文件内容必须是对象')
  }
  const record = flow as Record<string, unknown>
  if (record.kind !== FLOW_KIND && record.kind !== LEGACY_FLOW_KIND) {
    throw new ApiError(400, 'BAD_REQUEST', '流程文件的 kind 必须为 local-notes.flow')
  }
  const version = record.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ApiError(400, 'BAD_REQUEST', '流程文件的 schemaVersion 必须为正整数')
  }
  const sequence = record.sequence ?? 0
  if (typeof sequence !== 'number' || !Number.isInteger(sequence) || sequence < 0) {
    throw new ApiError(400, 'BAD_REQUEST', '流程文件的 sequence 必须为非负整数')
  }
  for (const key of ['frames', 'nodes', 'edges']) {
    if (!Array.isArray(record[key])) {
      throw new ApiError(400, 'BAD_REQUEST', `流程文件的 ${key} 必须为列表`)
    }
  }
  if (record.dimension !== undefined && !FLOW_DIMENSIONS.has(String(record.dimension))) {
    throw new ApiError(400, 'BAD_REQUEST', '流程文件的 dimension 必须为 2d 或 3d')
  }
  if (record.grid !== undefined) {
    const grid = record.grid
    if (!grid || typeof grid !== 'object' || Array.isArray(grid)) {
      throw new ApiError(400, 'BAD_REQUEST', '流程文件的 grid 必须为对象')
    }
    const gridRecord = grid as Record<string, unknown>
    if (gridRecord.unit !== undefined && !positiveNumber(gridRecord.unit)) {
      throw new ApiError(400, 'BAD_REQUEST', '流程文件的 grid.unit 必须为正数')
    }
    if (gridRecord.max !== undefined && !isTriple(gridRecord.max, true)) {
      throw new ApiError(400, 'BAD_REQUEST', '流程文件的 grid.max 必须为三个正数')
    }
  }
  if (record.dimension === '3d') validateFlow3d(record)
  return record.kind === FLOW_KIND ? record : { ...record, kind: FLOW_KIND }
}

export function dumpFlow(flow: Record<string, unknown>): string {
  return JSON.stringify(flow, null, 2) + '\n'
}
