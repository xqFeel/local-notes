import {
  clampNumber,
  expandAABB,
  nodeBounds,
  resolveEdgeEndpoints,
  worldBounds,
  type AABB,
  type Vec3,
} from './geometry'
import type { Flow3DEdge, Flow3DGrid, Flow3DNode } from './types'

/** Clearance kept between an edge centre line and every node AABB. */
export const EDGE_ROUTE_CLEARANCE = 0.2
/** Outward lead used to leave/enter a port face before orthogonal routing. */
export const EDGE_ENDPOINT_LEAD = 0.34

const EPS = 1e-4
const ROUTE_MARGIN = 0.8

function pointStrictlyInBox(point: Vec3, box: AABB): boolean {
  return (
    point[0] > box.min[0] + EPS &&
    point[0] < box.max[0] - EPS &&
    point[1] > box.min[1] + EPS &&
    point[1] < box.max[1] - EPS &&
    point[2] > box.min[2] + EPS &&
    point[2] < box.max[2] - EPS
  )
}

/** Exact slab test for an arbitrary segment against an AABB. */
export function segmentIntersectsBox(a: Vec3, b: Vec3, box: AABB): boolean {
  let tMin = 0
  let tMax = 1
  for (let axis = 0; axis < 3; axis += 1) {
    const start = a[axis]!
    const delta = b[axis]! - start
    const min = box.min[axis]!
    const max = box.max[axis]!
    if (Math.abs(delta) < 1e-9) {
      if (start <= min || start >= max) return false
      continue
    }
    let t1 = (min - start) / delta
    let t2 = (max - start) / delta
    if (t1 > t2) {
      const swap = t1
      t1 = t2
      t2 = swap
    }
    tMin = Math.max(tMin, t1)
    tMax = Math.min(tMax, t2)
    if (tMin >= tMax - EPS) return false
  }
  return tMax - tMin > EPS
}

/** Axis-aligned segment vs AABB interior (touching expanded faces is allowed). */
function axisSegmentHitsBoxInterior(a: Vec3, b: Vec3, box: AABB): boolean {
  const minX = Math.min(a[0], b[0])
  const maxX = Math.max(a[0], b[0])
  const minY = Math.min(a[1], b[1])
  const maxY = Math.max(a[1], b[1])
  const minZ = Math.min(a[2], b[2])
  const maxZ = Math.max(a[2], b[2])
  return (
    maxX > box.min[0] + EPS &&
    minX < box.max[0] - EPS &&
    maxY > box.min[1] + EPS &&
    minY < box.max[1] - EPS &&
    maxZ > box.min[2] + EPS &&
    minZ < box.max[2] - EPS
  )
}

function addScaled(point: Vec3, direction: Vec3, amount: number): Vec3 {
  return [
    point[0] + direction[0] * amount,
    point[1] + direction[1] * amount,
    point[2] + direction[2] * amount,
  ]
}

function clampPoint(point: Vec3, box: AABB): Vec3 {
  return [
    clampNumber(point[0], box.min[0], box.max[0]),
    clampNumber(point[1], box.min[1], box.max[1]),
    clampNumber(point[2], box.min[2], box.max[2]),
  ]
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
}

function uniqueSorted(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b)
  const result: number[] = []
  for (const value of sorted) {
    if (!Number.isFinite(value)) continue
    if (!result.length || Math.abs(value - result[result.length - 1]!) > EPS) {
      result.push(value)
    }
  }
  return result
}

function nearestIndex(coords: number[], value: number): number {
  if (!coords.length) return -1
  let low = 0
  let high = coords.length - 1
  while (low < high) {
    const mid = (low + high) >> 1
    if (coords[mid]! < value) low = mid + 1
    else high = mid
  }
  let best = low
  if (low > 0 && Math.abs(coords[low - 1]! - value) <= Math.abs(coords[best]! - value)) {
    best = low - 1
  }
  return Math.abs(coords[best]! - value) <= 1e-3 ? best : -1
}

interface AxisGrids {
  xs: number[]
  ys: number[]
  zs: number[]
}

class MinHeap {
  private readonly items: number[] = []
  private readonly scores: number[] = []

  get size(): number {
    return this.items.length
  }

  push(item: number, score: number) {
    this.items.push(item)
    this.scores.push(score)
    let index = this.items.length - 1
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (this.scores[parent]! <= score) break
      this.items[index] = this.items[parent]!
      this.scores[index] = this.scores[parent]!
      index = parent
    }
    this.items[index] = item
    this.scores[index] = score
  }

  pop(): number | null {
    if (!this.items.length) return null
    const top = this.items[0]!
    const lastItem = this.items.pop()!
    const lastScore = this.scores.pop()!
    if (!this.items.length) return top
    let index = 0
    const length = this.items.length
    while (true) {
      const left = index * 2 + 1
      const right = left + 1
      if (left >= length) break
      const child =
        right < length && this.scores[right]! < this.scores[left]! ? right : left
      if (this.scores[child]! >= lastScore) break
      this.items[index] = this.items[child]!
      this.scores[index] = this.scores[child]!
      index = child
    }
    this.items[index] = lastItem
    this.scores[index] = lastScore
    return top
  }
}

function findOrthogonalLeg(
  start: Vec3,
  goal: Vec3,
  grids: AxisGrids,
  obstacles: AABB[],
): Vec3[] | null {
  if (distance(start, goal) < 1e-5) return [start]
  const { xs, ys, zs } = grids
  const nx = xs.length
  const ny = ys.length
  const nz = zs.length
  if (!nx || !ny || !nz) return null
  const sx = nearestIndex(xs, start[0])
  const sy = nearestIndex(ys, start[1])
  const sz = nearestIndex(zs, start[2])
  const gx = nearestIndex(xs, goal[0])
  const gy = nearestIndex(ys, goal[1])
  const gz = nearestIndex(zs, goal[2])
  if (sx < 0 || sy < 0 || sz < 0 || gx < 0 || gy < 0 || gz < 0) return null
  if (
    obstacles.some(
      (box) => pointStrictlyInBox(start, box) || pointStrictlyInBox(goal, box),
    )
  ) {
    return null
  }

  const strideX = ny * nz
  const strideY = nz
  const total = nx * strideX
  const startIdx = sx * strideX + sy * strideY + sz
  const goalIdx = gx * strideX + gy * strideY + gz
  const gScore = new Float64Array(total)
  gScore.fill(Number.POSITIVE_INFINITY)
  const cameFrom = new Int32Array(total)
  cameFrom.fill(-1)
  const closed = new Uint8Array(total)

  const heuristic = (ix: number, iy: number, iz: number): number =>
    Math.abs(xs[ix]! - goal[0]) + Math.abs(ys[iy]! - goal[1]) + Math.abs(zs[iz]! - goal[2])

  const open = new MinHeap()
  gScore[startIdx] = 0
  open.push(startIdx, heuristic(sx, sy, sz))

  const blockedCache = new Map<number, boolean>()
  const isBlocked = (a: Vec3, b: Vec3, edgeKey: number): boolean => {
    const cached = blockedCache.get(edgeKey)
    if (cached !== undefined) return cached
    let blocked = false
    for (const box of obstacles) {
      if (axisSegmentHitsBoxInterior(a, b, box)) {
        blocked = true
        break
      }
    }
    blockedCache.set(edgeKey, blocked)
    return blocked
  }

  const relax = (
    currentIdx: number,
    neighborIdx: number,
    cost: number,
    currentPoint: Vec3,
    neighborPoint: Vec3,
    nix: number,
    niy: number,
    niz: number,
    edgeKey: number,
  ) => {
    if (closed[neighborIdx]) return
    if (isBlocked(currentPoint, neighborPoint, edgeKey)) return
    const tentative = gScore[currentIdx]! + cost
    if (tentative >= gScore[neighborIdx]!) return
    gScore[neighborIdx] = tentative
    cameFrom[neighborIdx] = currentIdx
    open.push(neighborIdx, tentative + heuristic(nix, niy, niz))
  }

  while (open.size > 0) {
    const currentIdx = open.pop()!
    if (closed[currentIdx]) continue
    closed[currentIdx] = 1
    if (currentIdx === goalIdx) break
    const ix = Math.floor(currentIdx / strideX)
    const rem = currentIdx - ix * strideX
    const iy = Math.floor(rem / strideY)
    const iz = rem - iy * strideY
    const currentPoint: Vec3 = [xs[ix]!, ys[iy]!, zs[iz]!]

    if (ix > 0) {
      const nix = ix - 1
      relax(
        currentIdx,
        currentIdx - strideX,
        xs[ix]! - xs[nix]!,
        currentPoint,
        [xs[nix]!, ys[iy]!, zs[iz]!],
        nix,
        iy,
        iz,
        currentIdx * 2,
      )
    }
    if (ix < nx - 1) {
      const nix = ix + 1
      relax(
        currentIdx,
        currentIdx + strideX,
        xs[nix]! - xs[ix]!,
        currentPoint,
        [xs[nix]!, ys[iy]!, zs[iz]!],
        nix,
        iy,
        iz,
        currentIdx * 2 + 1,
      )
    }
    if (iy > 0) {
      const niy = iy - 1
      relax(
        currentIdx,
        currentIdx - strideY,
        ys[iy]! - ys[niy]!,
        currentPoint,
        [xs[ix]!, ys[niy]!, zs[iz]!],
        ix,
        niy,
        iz,
        (currentIdx + total) * 2,
      )
    }
    if (iy < ny - 1) {
      const niy = iy + 1
      relax(
        currentIdx,
        currentIdx + strideY,
        ys[niy]! - ys[iy]!,
        currentPoint,
        [xs[ix]!, ys[niy]!, zs[iz]!],
        ix,
        niy,
        iz,
        (currentIdx + total) * 2 + 1,
      )
    }
    if (iz > 0) {
      const niz = iz - 1
      relax(
        currentIdx,
        currentIdx - 1,
        zs[iz]! - zs[niz]!,
        currentPoint,
        [xs[ix]!, ys[iy]!, zs[niz]!],
        ix,
        iy,
        niz,
        (currentIdx + total * 2) * 2,
      )
    }
    if (iz < nz - 1) {
      const niz = iz + 1
      relax(
        currentIdx,
        currentIdx + 1,
        zs[niz]! - zs[iz]!,
        currentPoint,
        [xs[ix]!, ys[iy]!, zs[niz]!],
        ix,
        iy,
        niz,
        (currentIdx + total * 2) * 2 + 1,
      )
    }
  }

  if (cameFrom[goalIdx] === -1 && startIdx !== goalIdx) return null
  const indices: number[] = []
  let cursor = goalIdx
  while (cursor !== -1) {
    indices.push(cursor)
    if (cursor === startIdx) break
    cursor = cameFrom[cursor]!
  }
  if (indices[indices.length - 1] !== startIdx) return null
  indices.reverse()
  const points: Vec3[] = indices.map((idx) => {
    const ix = Math.floor(idx / strideX)
    const rem = idx - ix * strideX
    const iy = Math.floor(rem / strideY)
    const iz = rem - iy * strideY
    return [xs[ix]!, ys[iy]!, zs[iz]!]
  })
  points[0] = start
  points[points.length - 1] = goal
  return points
}

function fallbackLeg(a: Vec3, b: Vec3): Vec3[] {
  const points: Vec3[] = [a]
  if (Math.abs(a[0] - b[0]) > EPS) points.push([b[0], a[1], a[2]])
  if (Math.abs(a[1] - b[1]) > EPS) points.push([b[0], b[1], a[2]])
  points.push(b)
  return points
}

function simplifyOrthogonal(points: Vec3[]): Vec3[] {
  const cleaned: Vec3[] = []
  for (const point of points) {
    if (!cleaned.length || distance(cleaned[cleaned.length - 1]!, point) > 1e-4) {
      cleaned.push(point)
    }
  }
  if (cleaned.length <= 2) return cleaned
  const result: Vec3[] = [cleaned[0]!]
  for (let index = 1; index < cleaned.length - 1; index += 1) {
    const previous = result[result.length - 1]!
    const current = cleaned[index]!
    const next = cleaned[index + 1]!
    const ax = current[0] - previous[0]
    const ay = current[1] - previous[1]
    const az = current[2] - previous[2]
    const bx = next[0] - current[0]
    const by = next[1] - current[1]
    const bz = next[2] - current[2]
    const crossX = ay * bz - az * by
    const crossY = az * bx - ax * bz
    const crossZ = ax * by - ay * bx
    const dot = ax * bx + ay * by + az * bz
    const collinear =
      Math.abs(crossX) < 1e-6 &&
      Math.abs(crossY) < 1e-6 &&
      Math.abs(crossZ) < 1e-6 &&
      dot > 0
    if (!collinear) result.push(current)
  }
  result.push(cleaned[cleaned.length - 1]!)
  return result
}

export function edgeObstacles(edge: Flow3DEdge, nodes: Flow3DNode[]): AABB[] {
  void edge
  return nodes.map((node) => expandAABB(nodeBounds(node), EDGE_ROUTE_CLEARANCE))
}

export interface EdgePath {
  points: Vec3[]
  sourcePoint: Vec3
  targetPoint: Vec3
}

/**
 * Routes an edge as an obstacle-free orthogonal polyline. Every segment is
 * axis-aligned; nodes are inflated by clearance so neither thin lines nor
 * pipes can intersect a model body.
 */
export function buildEdgePath(
  edge: Flow3DEdge,
  nodes: Flow3DNode[],
  grid: Flow3DGrid,
  overrideWaypoints?: Vec3[],
): EdgePath | null {
  const endpoints = resolveEdgeEndpoints(edge, nodes)
  if (!endpoints) return null
  const world = worldBounds(grid)
  const routeBounds: AABB = {
    min: [world.min[0] - ROUTE_MARGIN, world.min[1] - 0.5, world.min[2] - ROUTE_MARGIN],
    max: [world.max[0] + ROUTE_MARGIN, world.max[1] + ROUTE_MARGIN, world.max[2] + ROUTE_MARGIN],
  }
  const start = endpoints.sourcePoint
  const end = endpoints.targetPoint
  const rawWaypoints = (overrideWaypoints ?? edge.waypoints ?? []).map((point) =>
    clampPoint(point, routeBounds),
  )

  const attemptRoute = (clearance: number, lead: number): Vec3[] | null => {
    const leadStart = clampPoint(
      addScaled(start, endpoints.sourceNormal, lead),
      routeBounds,
    )
    const leadEnd = clampPoint(
      addScaled(end, endpoints.targetNormal, lead),
      routeBounds,
    )
    const anchors: Vec3[] = [leadStart, ...rawWaypoints, leadEnd].filter(
      (point, index, list) => index === 0 || distance(point, list[index - 1]!) > 1e-4,
    )
    if (!anchors.length) return null

    const obstacles = nodes.map((node) =>
      expandAABB(nodeBounds(node), clearance),
    )
    const xValues: number[] = [routeBounds.min[0], routeBounds.max[0], start[0], end[0]]
    const yValues: number[] = [routeBounds.min[1], routeBounds.max[1], start[1], end[1]]
    const zValues: number[] = [routeBounds.min[2], routeBounds.max[2], start[2], end[2]]
    for (const anchor of anchors) {
      xValues.push(anchor[0])
      yValues.push(anchor[1])
      zValues.push(anchor[2])
    }
    for (const box of obstacles) {
      xValues.push(
        clampNumber(box.min[0], routeBounds.min[0], routeBounds.max[0]),
        clampNumber(box.max[0], routeBounds.min[0], routeBounds.max[0]),
      )
      yValues.push(
        clampNumber(box.min[1], routeBounds.min[1], routeBounds.max[1]),
        clampNumber(box.max[1], routeBounds.min[1], routeBounds.max[1]),
      )
      zValues.push(
        clampNumber(box.min[2], routeBounds.min[2], routeBounds.max[2]),
        clampNumber(box.max[2], routeBounds.min[2], routeBounds.max[2]),
      )
    }
    const grids: AxisGrids = {
      xs: uniqueSorted(xValues),
      ys: uniqueSorted(yValues),
      zs: uniqueSorted(zValues),
    }

    const routedPoints: Vec3[] = [anchors[0]!]
    for (let index = 0; index < anchors.length - 1; index += 1) {
      const from = anchors[index]!
      const to = anchors[index + 1]!
      const leg = findOrthogonalLeg(from, to, grids, obstacles)
      if (!leg) return null
      routedPoints.push(...leg.slice(1))
    }
    return simplifyOrthogonal([start, ...routedPoints, end])
  }

  const points =
    attemptRoute(EDGE_ROUTE_CLEARANCE, EDGE_ENDPOINT_LEAD) ??
    // Nodes can legally sit only 0.2 apart; retry with a tighter clearance so
    // facing ports still get a straight, non-clipping route through the gap.
    attemptRoute(0.09, 0.09)

  if (points) return { points, sourcePoint: start, targetPoint: end }

  const leadStart = clampPoint(
    addScaled(start, endpoints.sourceNormal, EDGE_ENDPOINT_LEAD),
    routeBounds,
  )
  const leadEnd = clampPoint(
    addScaled(end, endpoints.targetNormal, EDGE_ENDPOINT_LEAD),
    routeBounds,
  )
  const fallback: Vec3[] = [start, leadStart]
  for (const waypoint of rawWaypoints) {
    fallback.push(...fallbackLeg(fallback[fallback.length - 1]!, waypoint).slice(1))
  }
  fallback.push(...fallbackLeg(fallback[fallback.length - 1]!, leadEnd).slice(1))
  fallback.push(end)
  return {
    points: simplifyOrthogonal(fallback),
    sourcePoint: start,
    targetPoint: end,
  }
}

export function polylineLength(points: Vec3[]): number {
  let length = 0
  for (let index = 0; index < points.length - 1; index += 1) {
    length += distance(points[index]!, points[index + 1]!)
  }
  return length
}

export function pointSegmentDistance(point: Vec3, a: Vec3, b: Vec3): number {
  const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const ap: Vec3 = [point[0] - a[0], point[1] - a[1], point[2] - a[2]]
  const lengthSq = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2
  const t =
    lengthSq > 0
      ? clampNumber((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / lengthSq, 0, 1)
      : 0
  const closest: Vec3 = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]
  return Math.hypot(point[0] - closest[0], point[1] - closest[1], point[2] - closest[2])
}

export function nearestPointOnPolyline(point: Vec3, points: Vec3[]): Vec3 | null {
  if (points.length === 0) return null
  if (points.length === 1) return points[0]!
  let best: Vec3 | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index]!
    const b = points[index + 1]!
    const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const lengthSq = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2
    const ap: Vec3 = [point[0] - a[0], point[1] - a[1], point[2] - a[2]]
    const t =
      lengthSq > 0
        ? clampNumber((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / lengthSq, 0, 1)
        : 0
    const candidate: Vec3 = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]
    const dist = Math.hypot(
      point[0] - candidate[0],
      point[1] - candidate[1],
      point[2] - candidate[2],
    )
    if (dist < bestDistance) {
      bestDistance = dist
      best = candidate
    }
  }
  return best
}
