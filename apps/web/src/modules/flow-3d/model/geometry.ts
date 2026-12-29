import {
  FLOW3D_MAX_SIZE,
  FLOW3D_MIN_SIZE,
  faceVector,
  type Flow3DEdge,
  type Flow3DFace,
  type Flow3DFrame,
  type Flow3DGrid,
  type Flow3DNode,
  type Flow3DPrimitive,
} from './types'

export type Vec3 = [number, number, number]

export interface AABB {
  min: Vec3
  max: Vec3
}

export const NODE_CLEARANCE = 0.2
export const FRAME_CLEARANCE = 0.5
export const ROUTE_CLEARANCE = 0.35

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function snapToGrid(value: number, unit: number): number {
  if (!Number.isFinite(unit) || unit <= 0) return value
  return Math.round(value / unit) * unit
}

export function nodeBounds(node: Pick<Flow3DNode, 'x' | 'y' | 'z' | 'width' | 'height' | 'depth'>): AABB {
  const hx = node.width / 2
  const hy = node.height / 2
  const hz = node.depth / 2
  return {
    min: [node.x - hx, node.y - hy, node.z - hz],
    max: [node.x + hx, node.y + hy, node.z + hz],
  }
}

export function frameBounds(frame: Pick<Flow3DFrame, 'x' | 'y' | 'z' | 'width' | 'height' | 'depth'>): AABB {
  const hx = frame.width / 2
  const hy = frame.height / 2
  const hz = frame.depth / 2
  return {
    min: [frame.x - hx, frame.y - hy, frame.z - hz],
    max: [frame.x + hx, frame.y + hy, frame.z + hz],
  }
}

export function aabbIntersects(a: AABB, b: AABB, gap = 0): boolean {
  return (
    a.min[0] < b.max[0] + gap &&
    a.max[0] > b.min[0] - gap &&
    a.min[1] < b.max[1] + gap &&
    a.max[1] > b.min[1] - gap &&
    a.min[2] < b.max[2] + gap &&
    a.max[2] > b.min[2] - gap
  )
}

export function aabbContains(outer: AABB, inner: AABB, padding = 0): boolean {
  return (
    inner.min[0] >= outer.min[0] + padding &&
    inner.max[0] <= outer.max[0] - padding &&
    inner.min[1] >= outer.min[1] + padding &&
    inner.max[1] <= outer.max[1] - padding &&
    inner.min[2] >= outer.min[2] + padding &&
    inner.max[2] <= outer.max[2] - padding
  )
}

export function expandAABB(box: AABB, amount: number): AABB {
  return {
    min: [box.min[0] - amount, box.min[1] - amount, box.min[2] - amount],
    max: [box.max[0] + amount, box.max[1] + amount, box.max[2] + amount],
  }
}

export function worldBounds(grid: Flow3DGrid): AABB {
  const [mx, my, mz] = grid.max
  return {
    min: [-mx / 2, 0, -mz / 2],
    max: [mx / 2, my, mz / 2],
  }
}

export function clampNodeSize(
  primitive: Flow3DPrimitive,
  size: Vec3,
  grid: Flow3DGrid,
): Vec3 {
  const maxSize = Math.max(
    FLOW3D_MIN_SIZE,
    Math.min(FLOW3D_MAX_SIZE, grid.max[0], grid.max[1], grid.max[2]),
  )
  let [w, h, d] = size.map((v) => clampNumber(v, FLOW3D_MIN_SIZE, maxSize)) as Vec3
  if (primitive === 'sphere' || primitive === 'octahedron') {
    const uniform = clampNumber(Math.max(w, h, d), FLOW3D_MIN_SIZE, maxSize)
    w = uniform
    h = uniform
    d = uniform
  } else if (primitive === 'cylinder') {
    const diameter = clampNumber(Math.max(w, d), FLOW3D_MIN_SIZE, maxSize)
    w = diameter
    d = diameter
    h = clampNumber(h, FLOW3D_MIN_SIZE, maxSize)
  }
  return [w, h, d]
}

export function clampNodeToGrid(node: Flow3DNode, grid: Flow3DGrid): Flow3DNode {
  const bounds = worldBounds(grid)
  const [w, h, d] = clampNodeSize(node.primitive, [node.width, node.height, node.depth], grid)
  const x = clampNumber(node.x, bounds.min[0] + w / 2, bounds.max[0] - w / 2)
  const y = clampNumber(node.y, bounds.min[1] + h / 2, bounds.max[1] - h / 2)
  const z = clampNumber(node.z, bounds.min[2] + d / 2, bounds.max[2] - d / 2)
  return { ...node, width: w, height: h, depth: d, x, y, z }
}

export function nodesOverlap(
  node: Flow3DNode,
  position: Vec3,
  others: Flow3DNode[],
): boolean {
  const box = nodeBounds({ ...node, x: position[0], y: position[1], z: position[2] })
  for (const other of others) {
    if (other.id === node.id) continue
    if (aabbIntersects(box, nodeBounds(other), NODE_CLEARANCE)) return true
  }
  return false
}

export function resolveNodePosition(
  node: Flow3DNode,
  current: Vec3,
  proposed: Vec3,
  others: Flow3DNode[],
  grid: Flow3DGrid,
): Vec3 {
  const bounds = worldBounds(grid)
  const hx = node.width / 2
  const hy = node.height / 2
  const hz = node.depth / 2
  const clamp = (p: Vec3): Vec3 => [
    clampNumber(p[0], bounds.min[0] + hx, bounds.max[0] - hx),
    clampNumber(p[1], bounds.min[1] + hy, bounds.max[1] - hy),
    clampNumber(p[2], bounds.min[2] + hz, bounds.max[2] - hz),
  ]
  const start = clamp(current)
  const target = clamp(proposed)
  if (!nodesOverlap(node, target, others)) return target

  // Axis sliding keeps the drag responsive around obstacles.
  const candidates: Vec3[] = [
    clamp([target[0], start[1], start[2]]),
    clamp([start[0], start[1], target[2]]),
    clamp([start[0], target[1], start[2]]),
    clamp([target[0], target[1], start[2]]),
    clamp([target[0], start[1], target[2]]),
    clamp([start[0], target[1], target[2]]),
  ]
  for (const candidate of candidates) {
    if (!nodesOverlap(node, candidate, others)) return candidate
  }
  return start
}

export function findFreeNodePosition(
  node: Flow3DNode,
  start: Vec3,
  others: Flow3DNode[],
  grid: Flow3DGrid,
): Vec3 {
  const bounds = worldBounds(grid)
  const step = Math.max(0.25, grid.unit / 2)
  const base = resolveNodePosition(node, start, start, others, grid)
  if (!nodesOverlap(node, base, others)) return base
  for (let ring = 1; ring <= 24; ring += 1) {
    for (const [dx, dy, dz] of [
      [step, 0, 0],
      [-step, 0, 0],
      [0, 0, step],
      [0, 0, -step],
      [0, step, 0],
      [step, 0, step],
      [-step, 0, step],
      [step, 0, -step],
      [-step, 0, -step],
    ]) {
      const candidate: Vec3 = [
        clampNumber(start[0] + dx * ring, bounds.min[0] + node.width / 2, bounds.max[0] - node.width / 2),
        clampNumber(start[1] + dy * ring, bounds.min[1] + node.height / 2, bounds.max[1] - node.height / 2),
        clampNumber(start[2] + dz * ring, bounds.min[2] + node.depth / 2, bounds.max[2] - node.depth / 2),
      ]
      if (!nodesOverlap(node, candidate, others)) return candidate
    }
  }
  return base
}

export function resolveFrameMove(
  frame: Flow3DFrame,
  proposed: Vec3,
  frames: Flow3DFrame[],
  nodes: Flow3DNode[],
  grid: Flow3DGrid,
): Vec3 {
  const bounds = worldBounds(grid)
  const members = nodes.filter((node) => node.parentId === frame.id)
  const clamp = (p: Vec3): Vec3 => [
    clampNumber(p[0], bounds.min[0] + frame.width / 2, bounds.max[0] - frame.width / 2),
    clampNumber(p[1], bounds.min[1] + frame.height / 2, bounds.max[1] - frame.height / 2),
    clampNumber(p[2], bounds.min[2] + frame.depth / 2, bounds.max[2] - frame.depth / 2),
  ]
  const valid = (p: Vec3): boolean => {
    const movedFrame = { ...frame, x: p[0], y: p[1], z: p[2] }
    const box = frameBounds(movedFrame)
    for (const other of frames) {
      if (other.id === frame.id) continue
      if (aabbIntersects(box, frameBounds(other), FRAME_CLEARANCE)) return false
    }
    const dx = p[0] - frame.x
    const dy = p[1] - frame.y
    const dz = p[2] - frame.z
    for (const member of members) {
      const moved = { ...member, x: member.x + dx, y: member.y + dy, z: member.z + dz }
      const mbox = nodeBounds(moved)
      if (
        mbox.min[0] < bounds.min[0] ||
        mbox.max[0] > bounds.max[0] ||
        mbox.min[1] < bounds.min[1] ||
        mbox.max[1] > bounds.max[1] ||
        mbox.min[2] < bounds.min[2] ||
        mbox.max[2] > bounds.max[2]
      ) {
        return false
      }
      for (const node of nodes) {
        if (node.parentId === frame.id) continue
        if (aabbIntersects(mbox, nodeBounds(node), NODE_CLEARANCE)) return false
      }
    }
    return true
  }
  const target = clamp(proposed)
  if (valid(target)) return target
  const start: Vec3 = [frame.x, frame.y, frame.z]
  for (const candidate of [
    clamp([target[0], start[1], start[2]]),
    clamp([start[0], start[1], target[2]]),
    clamp([start[0], target[1], start[2]]),
  ]) {
    if (valid(candidate)) return candidate
  }
  return start
}

export function portPoint(node: Flow3DNode, face: Flow3DFace): Vec3 {
  const vector = faceVector(face)
  const [hx, hy, hz] = [node.width / 2, node.height / 2, node.depth / 2]
  return [
    node.x + vector[0] * hx,
    node.y + vector[1] * hy,
    node.z + vector[2] * hz,
  ]
}

export function portNormal(face: Flow3DFace): Vec3 {
  return faceVector(face)
}

export function resolveEdgeEndpoints(
  edge: Flow3DEdge,
  nodes: Flow3DNode[],
): {
  sourcePoint: Vec3
  targetPoint: Vec3
  sourceNormal: Vec3
  targetNormal: Vec3
  sourceNode: Flow3DNode
  targetNode: Flow3DNode
} | null {
  const sourceNode = nodes.find((node) => node.id === edge.source)
  const targetNode = nodes.find((node) => node.id === edge.target)
  if (!sourceNode || !targetNode) return null
  const sourceFace = edge.sourceHandle ?? '+x'
  const targetFace = edge.targetHandle ?? '-x'
  return {
    sourcePoint: portPoint(sourceNode, sourceFace),
    targetPoint: portPoint(targetNode, targetFace),
    sourceNormal: portNormal(sourceFace),
    targetNormal: portNormal(targetFace),
    sourceNode,
    targetNode,
  }
}

export function isWaypointInsideNode(
  point: Vec3,
  node: Flow3DNode,
  clearance = ROUTE_CLEARANCE,
): boolean {
  const box = expandAABB(nodeBounds(node), clearance)
  return (
    point[0] >= box.min[0] &&
    point[0] <= box.max[0] &&
    point[1] >= box.min[1] &&
    point[1] <= box.max[1] &&
    point[2] >= box.min[2] &&
    point[2] <= box.max[2]
  )
}

export function clampWaypoint(
  point: Vec3,
  edge: Flow3DEdge,
  nodes: Flow3DNode[],
  grid: Flow3DGrid,
): Vec3 {
  const bounds = worldBounds(grid)
  let [x, y, z] = point.map((value, index) =>
    clampNumber(value, bounds.min[index], bounds.max[index]),
  ) as Vec3
  for (let pass = 0; pass < 3; pass += 1) {
    let moved = false
    for (const node of nodes) {
      if (!isWaypointInsideNode([x, y, z], node)) continue
      const box = expandAABB(nodeBounds(node), ROUTE_CLEARANCE + 0.05)
      const candidates: Vec3[] = [
        [box.min[0] - 0.01, y, z],
        [box.max[0] + 0.01, y, z],
        [x, box.max[1] + 0.01, z],
        [x, y, box.min[2] - 0.01],
        [x, y, box.max[2] + 0.01],
      ]
      let best: Vec3 | null = null
      let bestDistance = Number.POSITIVE_INFINITY
      for (const candidate of candidates) {
        const clamped = candidate.map((value, index) =>
          clampNumber(value, bounds.min[index], bounds.max[index]),
        ) as Vec3
        const distance = Math.hypot(
          clamped[0] - x,
          clamped[1] - y,
          clamped[2] - z,
        )
        if (distance < bestDistance && !isWaypointInsideNode(clamped, node, 0)) {
          best = clamped
          bestDistance = distance
        }
      }
      if (best) {
        ;[x, y, z] = best
        moved = true
      }
    }
    if (!moved) break
  }
  return [x, y, z]
}

export interface ResizeAnchorAxis {
  fixed: number
  direction: 1 | -1
}

export interface ResizeAnchor {
  x?: ResizeAnchorAxis
  y?: ResizeAnchorAxis
  z?: ResizeAnchorAxis
}

export interface NodeResizeResult {
  position: Vec3
  size: Vec3
}

export function buildResizeAnchor(
  node: Flow3DNode,
  spec:
    | { kind: 'face'; face: Flow3DFace }
    | { kind: 'corner'; signs: { x: 1 | -1; y: 1 | -1; z: 1 | -1 } },
): ResizeAnchor {
  const minX = node.x - node.width / 2
  const maxX = node.x + node.width / 2
  const minY = node.y - node.height / 2
  const maxY = node.y + node.height / 2
  const minZ = node.z - node.depth / 2
  const maxZ = node.z + node.depth / 2
  if (spec.kind === 'corner') {
    return {
      x: { fixed: spec.signs.x > 0 ? minX : maxX, direction: spec.signs.x },
      y: { fixed: spec.signs.y > 0 ? minY : maxY, direction: spec.signs.y },
      z: { fixed: spec.signs.z > 0 ? minZ : maxZ, direction: spec.signs.z },
    }
  }
  switch (spec.face) {
    case '+x':
      return { x: { fixed: minX, direction: 1 } }
    case '-x':
      return { x: { fixed: maxX, direction: -1 } }
    case '+y':
      return { y: { fixed: minY, direction: 1 } }
    case '-y':
      return { y: { fixed: maxY, direction: -1 } }
    case '+z':
      return { z: { fixed: minZ, direction: 1 } }
    default:
      return { z: { fixed: maxZ, direction: -1 } }
  }
}

/**
 * Resolves a direct-manipulation resize. The anchor face/corner stays fixed,
 * size is clamped by primitive rules and grid bounds, and collision uses a
 * monotonic binary search from the original legal box to the requested one.
 */
export function resolveAnchoredResize(
  node: Flow3DNode,
  desiredSize: Vec3,
  anchor: ResizeAnchor,
  others: Flow3DNode[],
  grid: Flow3DGrid,
): NodeResizeResult {
  const bounds = worldBounds(grid)
  const originalSize: Vec3 = [node.width, node.height, node.depth]
  const originalPosition: Vec3 = [node.x, node.y, node.z]
  const centers: Vec3 = [node.x, node.y, node.z]
  const axes = ['x', 'y', 'z'] as const
  const sized = clampNodeSize(node.primitive, desiredSize, grid)

  const limits: Vec3 = [0, 0, 0]
  for (let index = 0; index < 3; index += 1) {
    const axisAnchor = anchor[axes[index]!]
    if (axisAnchor) {
      const maxByBounds =
        axisAnchor.direction > 0
          ? bounds.max[index]! - axisAnchor.fixed
          : axisAnchor.fixed - bounds.min[index]!
      limits[index] = Math.max(FLOW3D_MIN_SIZE, maxByBounds)
    } else {
      const center = centers[index]!
      const maxByBounds =
        2 * Math.min(center - bounds.min[index]!, bounds.max[index]! - center)
      limits[index] = Math.max(FLOW3D_MIN_SIZE, maxByBounds)
    }
  }

  let size: Vec3
  if (node.primitive === 'cylinder') {
    const diameter = Math.max(
      FLOW3D_MIN_SIZE,
      Math.min(sized[0], sized[2], limits[0], limits[2]),
    )
    const height = Math.max(FLOW3D_MIN_SIZE, Math.min(sized[1], limits[1]))
    size = [diameter, height, diameter]
  } else {
    size = [
      Math.max(FLOW3D_MIN_SIZE, Math.min(sized[0], limits[0])),
      Math.max(FLOW3D_MIN_SIZE, Math.min(sized[1], limits[1])),
      Math.max(FLOW3D_MIN_SIZE, Math.min(sized[2], limits[2])),
    ]
  }

  const positionFor = (nextSize: Vec3): Vec3 => {
    const result: Vec3 = [centers[0], centers[1], centers[2]]
    for (let index = 0; index < 3; index += 1) {
      const axisAnchor = anchor[axes[index]!]
      if (axisAnchor) {
        result[index] = axisAnchor.fixed + axisAnchor.direction * nextSize[index]! / 2
      }
    }
    return result
  }

  const nodeFor = (nextSize: Vec3): Flow3DNode => ({
    ...node,
    width: nextSize[0],
    height: nextSize[1],
    depth: nextSize[2],
  })
  const overlaps = (position: Vec3, nextSize: Vec3): boolean =>
    nodesOverlap(nodeFor(nextSize), position, others)

  const desiredPosition = positionFor(size)
  if (!overlaps(desiredPosition, size)) {
    return { position: desiredPosition, size }
  }
  if (overlaps(originalPosition, originalSize)) {
    return { position: originalPosition, size: originalSize }
  }

  let low = 0
  let high = 1
  let bestPosition = originalPosition
  let bestSize = originalSize
  for (let iteration = 0; iteration < 18; iteration += 1) {
    const mid = (low + high) / 2
    const candidateSize: Vec3 = [
      originalSize[0] + (size[0] - originalSize[0]) * mid,
      originalSize[1] + (size[1] - originalSize[1]) * mid,
      originalSize[2] + (size[2] - originalSize[2]) * mid,
    ]
    const candidatePosition = positionFor(candidateSize)
    if (!overlaps(candidatePosition, candidateSize)) {
      low = mid
      bestPosition = candidatePosition
      bestSize = candidateSize
    } else {
      high = mid
    }
  }
  return { position: bestPosition, size: bestSize }
}

export const FLOW3D_MIN_FRAME_SIZE = 2

export function buildFrameResizeAnchor(
  frame: Flow3DFrame,
  signs: { x: 1 | -1; y: 1 | -1; z: 1 | -1 },
): ResizeAnchor {
  const minX = frame.x - frame.width / 2
  const maxX = frame.x + frame.width / 2
  const minY = frame.y - frame.height / 2
  const maxY = frame.y + frame.height / 2
  const minZ = frame.z - frame.depth / 2
  const maxZ = frame.z + frame.depth / 2
  return {
    x: { fixed: signs.x > 0 ? minX : maxX, direction: signs.x },
    y: { fixed: signs.y > 0 ? minY : maxY, direction: signs.y },
    z: { fixed: signs.z > 0 ? minZ : maxZ, direction: signs.z },
  }
}

export function resolveAnchoredFrameResize(
  frame: Flow3DFrame,
  desiredSize: Vec3,
  anchor: ResizeAnchor,
  frames: Flow3DFrame[],
  grid: Flow3DGrid,
): NodeResizeResult {
  const bounds = worldBounds(grid)
  const originalSize: Vec3 = [frame.width, frame.height, frame.depth]
  const originalPosition: Vec3 = [frame.x, frame.y, frame.z]
  const axes = ['x', 'y', 'z'] as const
  const size: Vec3 = [0, 0, 0]
  for (let index = 0; index < 3; index += 1) {
    const axisAnchor = anchor[axes[index]!]
    const maxByBounds = axisAnchor
      ? axisAnchor.direction > 0
        ? bounds.max[index]! - axisAnchor.fixed
        : axisAnchor.fixed - bounds.min[index]!
      : Math.max(
          frame[axes[index]!] + originalSize[index]! / 2,
          bounds.max[index]! - (frame[axes[index]!] - originalSize[index]! / 2),
        )
    const maxByGrid = Math.max(FLOW3D_MIN_FRAME_SIZE, grid.max[index]! - 0.5)
    const limit = Math.max(FLOW3D_MIN_FRAME_SIZE, Math.min(maxByBounds, maxByGrid))
    size[index] = clampNumber(desiredSize[index]!, FLOW3D_MIN_FRAME_SIZE, limit)
  }

  const positionFor = (nextSize: Vec3): Vec3 => {
    const result: Vec3 = [frame.x, frame.y, frame.z]
    for (let index = 0; index < 3; index += 1) {
      const axisAnchor = anchor[axes[index]!]
      if (axisAnchor) {
        result[index] = axisAnchor.fixed + axisAnchor.direction * nextSize[index]! / 2
      }
    }
    return result
  }
  const frameFor = (nextSize: Vec3, position: Vec3): Flow3DFrame => ({
    ...frame,
    x: position[0],
    y: position[1],
    z: position[2],
    width: nextSize[0],
    height: nextSize[1],
    depth: nextSize[2],
  })
  const overlaps = (position: Vec3, nextSize: Vec3): boolean => {
    const candidate = frameBounds(frameFor(nextSize, position))
    return frames.some(
      (other) =>
        other.id !== frame.id &&
        aabbIntersects(candidate, frameBounds(other), FRAME_CLEARANCE),
    )
  }

  const desiredPosition = positionFor(size)
  if (!overlaps(desiredPosition, size)) {
    return { position: desiredPosition, size }
  }
  if (overlaps(originalPosition, originalSize)) {
    return { position: originalPosition, size: originalSize }
  }

  let low = 0
  let high = 1
  let bestPosition = originalPosition
  let bestSize = originalSize
  for (let iteration = 0; iteration < 18; iteration += 1) {
    const mid = (low + high) / 2
    const candidateSize: Vec3 = [
      originalSize[0] + (size[0] - originalSize[0]) * mid,
      originalSize[1] + (size[1] - originalSize[1]) * mid,
      originalSize[2] + (size[2] - originalSize[2]) * mid,
    ]
    const candidatePosition = positionFor(candidateSize)
    if (!overlaps(candidatePosition, candidateSize)) {
      low = mid
      bestPosition = candidatePosition
      bestSize = candidateSize
    } else {
      high = mid
    }
  }
  return { position: bestPosition, size: bestSize }
}

export const FRAME_SNAP_DISTANCE = 0.1
export const FRAME_SNAP_GAP = 0.2

function frameInsideSnapAxis(
  center: number,
  half: number,
  min: number,
  max: number,
): number | null {
  if (max - min < 2 * half + 0.1) return null
  if (max - min < 2 * half + 2 * FRAME_SNAP_GAP) return (min + max) / 2
  const innerMin = min + FRAME_SNAP_GAP + half
  const innerMax = max - FRAME_SNAP_GAP - half
  if (center <= innerMin + FRAME_SNAP_DISTANCE) return innerMin
  if (center >= innerMax - FRAME_SNAP_DISTANCE) return innerMax
  return null
}

function frameOutsideSnapAxis(
  center: number,
  half: number,
  min: number,
  max: number,
): number | null {
  if (center < min) {
    if (center + half > min - FRAME_SNAP_GAP - FRAME_SNAP_DISTANCE) {
      return min - FRAME_SNAP_GAP - half
    }
    return null
  }
  if (center > max) {
    if (center - half < max + FRAME_SNAP_GAP + FRAME_SNAP_DISTANCE) {
      return max + FRAME_SNAP_GAP + half
    }
    return null
  }
  return null
}

/**
 * Frame interception snap with hysteresis:
 * - a child node snaps flush inside its frame; it only leaves once dragged
 *   beyond the movement threshold past the border;
 * - an external node is held flush outside until its centre enters deeper
 *   than the threshold, then snaps inside.
 * Only XZ is snapped; Y is preserved.
 */
export function snapNodeToFrames(
  node: Pick<Flow3DNode, 'x' | 'y' | 'z' | 'width' | 'height' | 'depth' | 'parentId'>,
  position: Vec3,
  frames: Flow3DFrame[],
  grid: Flow3DGrid,
  previousPosition?: Vec3,
): Vec3 {
  if (!frames.length) return position
  const bounds = worldBounds(grid)
  const halfW = node.width / 2
  const halfD = node.depth / 2
  const nodeMinY = position[1] - node.height / 2
  const nodeMaxY = position[1] + node.height / 2
  const threshold = FRAME_SNAP_DISTANCE
  let best: { position: Vec3; distance: number } | null = null

  for (const frame of frames) {
    const frameBox = frameBounds(frame)
    if (nodeMaxY < frameBox.min[1] || nodeMinY > frameBox.max[1]) continue
    const cx = position[0]
    const cz = position[2]
    const minX = frameBox.min[0]
    const maxX = frameBox.max[0]
    const minZ = frameBox.min[2]
    const maxZ = frameBox.max[2]
    const fitsInside =
      maxX - minX >= 2 * halfW + 0.1 && maxZ - minZ >= 2 * halfD + 0.1
    const previous = previousPosition ?? position
    const previousCenterInside =
      previous[0] > minX &&
      previous[0] < maxX &&
      previous[2] > minZ &&
      previous[2] < maxZ
    const wasInside = node.parentId === frame.id || previousCenterInside
    let targetInside = wasInside

    if (fitsInside) {
      if (wasInside) {
        const outsideBeyondThreshold =
          cx < minX - threshold ||
          cx > maxX + threshold ||
          cz < minZ - threshold ||
          cz > maxZ + threshold
        targetInside = !outsideBeyondThreshold
      } else {
        const entryX = Math.min(threshold, halfW + FRAME_SNAP_GAP)
        const entryZ = Math.min(threshold, halfD + FRAME_SNAP_GAP)
        const depthX = Math.min(cx - minX, maxX - cx)
        const depthZ = Math.min(cz - minZ, maxZ - cz)
        targetInside = depthX > entryX && depthZ > entryZ
      }
    } else {
      targetInside = false
    }

    let nextX = cx
    let nextZ = cz
    if (targetInside) {
      const snappedX = frameInsideSnapAxis(cx, halfW, minX, maxX)
      const snappedZ = frameInsideSnapAxis(cz, halfD, minZ, maxZ)
      if (snappedX === null && snappedZ === null) continue
      nextX = snappedX ?? cx
      nextZ = snappedZ ?? cz
    } else {
      const centerInside =
        cx >= minX && cx <= maxX && cz >= minZ && cz <= maxZ
      if (centerInside) {
        // Centre is still within the frame border band; push to nearest side.
        const dxMin = cx - minX
        const dxMax = maxX - cx
        const dzMin = cz - minZ
        const dzMax = maxZ - cz
        const minDistance = Math.min(dxMin, dxMax, dzMin, dzMax)
        if (minDistance === dxMin) nextX = minX - FRAME_SNAP_GAP - halfW
        else if (minDistance === dxMax) nextX = maxX + FRAME_SNAP_GAP + halfW
        else if (minDistance === dzMin) nextZ = minZ - FRAME_SNAP_GAP - halfD
        else nextZ = maxZ + FRAME_SNAP_GAP + halfD
        // Keep the other axis near an outer border snap if applicable.
        if (minDistance === dxMin || minDistance === dxMax) {
          const snappedZ = frameOutsideSnapAxis(cz, halfD, minZ, maxZ)
          if (snappedZ !== null) nextZ = snappedZ
        } else {
          const snappedX = frameOutsideSnapAxis(cx, halfW, minX, maxX)
          if (snappedX !== null) nextX = snappedX
        }
      } else {
        const snappedX = frameOutsideSnapAxis(cx, halfW, minX, maxX)
        const snappedZ = frameOutsideSnapAxis(cz, halfD, minZ, maxZ)
        if (snappedX === null && snappedZ === null) continue
        nextX = snappedX ?? cx
        nextZ = snappedZ ?? cz
      }
    }

    if (Math.abs(nextX - cx) < 1e-4 && Math.abs(nextZ - cz) < 1e-4) continue
    const clampedX = clampNumber(nextX, bounds.min[0] + halfW, bounds.max[0] - halfW)
    const clampedZ = clampNumber(nextZ, bounds.min[2] + halfD, bounds.max[2] - halfD)
    const distance = Math.hypot(clampedX - cx, clampedZ - cz)
    if (!best || distance < best.distance) {
      best = {
        position: [clampedX, position[1], clampedZ],
        distance,
      }
    }
  }
  return best ? best.position : position
}

/**
 * Applies Frame-edge snapping to a resize result while preserving the
 * opposite anchor face/corner. A node anchored inside a frame cannot grow
 * across its inner border; an outside node stops flush outside the border.
 */
export function constrainResizeToFrames(
  startNode: Flow3DNode,
  position: Vec3,
  size: Vec3,
  anchor: ResizeAnchor,
  frames: Flow3DFrame[],
  grid: Flow3DGrid,
): NodeResizeResult {
  if (!frames.length) return { position, size }
  void grid
  const nextSize: Vec3 = [size[0], size[1], size[2]]
  const nextPosition: Vec3 = [position[0], position[1], position[2]]
  const originalSize: Vec3 = [startNode.width, startNode.height, startNode.depth]
  const startBox = nodeBounds(startNode)
  const axes: Array<{ key: 'x' | 'z'; index: 0 | 2 }> = [
    { key: 'x', index: 0 },
    { key: 'z', index: 2 },
  ]

  for (const frame of frames) {
    const frameBox = frameBounds(frame)
    const candidateMinY = position[1] - nextSize[1] / 2
    const candidateMaxY = position[1] + nextSize[1] / 2
    if (candidateMaxY <= frameBox.min[1] + 1e-4 || candidateMinY >= frameBox.max[1] - 1e-4) {
      continue
    }
    const startInside =
      startNode.parentId === frame.id ||
      (startNode.x > frameBox.min[0] &&
        startNode.x < frameBox.max[0] &&
        startNode.z > frameBox.min[2] &&
        startNode.z < frameBox.max[2])

    for (const { key, index } of axes) {
      const anchorAxis = anchor[key]
      const changed = Math.abs(nextSize[index] - originalSize[index]) > 1e-4
      if (startInside) {
        const lo = frameBox.min[index] + FRAME_SNAP_GAP
        const hi = frameBox.max[index] - FRAME_SNAP_GAP
        if (anchorAxis) {
          const boundary = anchorAxis.direction > 0 ? hi : lo
          const maxSize =
            anchorAxis.direction > 0 ? boundary - anchorAxis.fixed : anchorAxis.fixed - boundary
          if (maxSize > 0) {
            if (nextSize[index] > maxSize) {
              nextSize[index] = maxSize
            } else if (changed) {
              const edge = anchorAxis.fixed + anchorAxis.direction * nextSize[index]
              const distance = (boundary - edge) * anchorAxis.direction
              if (distance >= 0 && distance <= FRAME_SNAP_DISTANCE) {
                nextSize[index] = maxSize
              }
            }
          }
        } else if (changed && startNode.primitive !== 'cylinder') {
          const center = position[index]
          const maxSize = 2 * Math.min(center - lo, hi - center)
          if (maxSize > 0) {
            if (nextSize[index] > maxSize) nextSize[index] = maxSize
            else if (changed) {
              const edge = center + nextSize[index] / 2
              if (hi - edge <= FRAME_SNAP_DISTANCE) nextSize[index] = maxSize
            }
          }
        } else if (changed && startNode.primitive === 'cylinder') {
          const center = position[index]
          const maxSize = 2 * Math.min(center - lo, hi - center)
          if (maxSize > 0 && nextSize[index] > maxSize) nextSize[index] = maxSize
        }
      } else {
        const startMin = startBox.min[index]
        const startMax = startBox.max[index]
        if (startMax <= frameBox.min[index] + 1e-4) {
          const boundary = frameBox.min[index] - FRAME_SNAP_GAP
          if (anchorAxis) {
            if (anchorAxis.direction > 0) {
              const maxSize = boundary - anchorAxis.fixed
              if (maxSize > 0) {
                if (nextSize[index] > maxSize) nextSize[index] = maxSize
                else if (changed) {
                  const edge = anchorAxis.fixed + nextSize[index]
                  if (boundary - edge <= FRAME_SNAP_DISTANCE) nextSize[index] = maxSize
                }
              }
            }
          } else if (changed) {
            const center = position[index]
            if (center < boundary) {
              const maxSize = 2 * (boundary - center)
              if (maxSize > 0) {
                if (nextSize[index] > maxSize) nextSize[index] = maxSize
                else if (boundary - (center + nextSize[index] / 2) <= FRAME_SNAP_DISTANCE) {
                  nextSize[index] = maxSize
                }
              }
            }
          }
        } else if (startMin >= frameBox.max[index] - 1e-4) {
          const boundary = frameBox.max[index] + FRAME_SNAP_GAP
          if (anchorAxis) {
            if (anchorAxis.direction < 0) {
              const maxSize = anchorAxis.fixed - boundary
              if (maxSize > 0) {
                if (nextSize[index] > maxSize) nextSize[index] = maxSize
                else if (changed) {
                  const edge = anchorAxis.fixed - nextSize[index]
                  if (edge - boundary <= FRAME_SNAP_DISTANCE) nextSize[index] = maxSize
                }
              }
            }
          } else if (changed) {
            const center = position[index]
            if (center > boundary) {
              const maxSize = 2 * (center - boundary)
              if (maxSize > 0) {
                if (nextSize[index] > maxSize) nextSize[index] = maxSize
                else if (center - nextSize[index] / 2 - boundary <= FRAME_SNAP_DISTANCE) {
                  nextSize[index] = maxSize
                }
              }
            }
          }
        }
      }
    }

    if (startNode.primitive === 'cylinder') {
      const diameter = Math.min(nextSize[0], nextSize[2])
      nextSize[0] = diameter
      nextSize[2] = diameter
    }
    for (const { key, index } of axes) {
      const anchorAxis = anchor[key]
      if (anchorAxis) {
        nextPosition[index] = anchorAxis.fixed + anchorAxis.direction * nextSize[index] / 2
      }
    }
  }

  return { position: nextPosition, size: nextSize }
}
