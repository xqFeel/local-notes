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
const LOCAL_OBSTACLE_MARGIN = 2
const MAX_ASTAR_EXPANSIONS = 150000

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

export function polylineIntersectsBox(points: Vec3[], box: AABB): boolean {
  for (let index = 0; index < points.length - 1; index += 1) {
    if (segmentIntersectsBox(points[index]!, points[index + 1]!, box)) return true
  }
  return false
}

function polylineHitsAnyBox(points: Vec3[], boxes: AABB[]): boolean {
  for (const box of boxes) {
    if (polylineIntersectsBox(points, box)) return true
  }
  return false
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

/** Sparse A* on the coordinate-compressed grid: memory is proportional to visited cells. */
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
  const startIdx = sx * strideX + sy * strideY + sz
  const goalIdx = gx * strideX + gy * strideY + gz
  if (startIdx === goalIdx) return [start, goal]

  const gScore = new Map<number, number>()
  const cameFrom = new Map<number, number>()
  const closed = new Set<number>()
  const blockedCache = new Map<number, boolean>()
  const heuristic = (ix: number, iy: number, iz: number): number =>
    Math.abs(xs[ix]! - goal[0]) +
    Math.abs(ys[iy]! - goal[1]) +
    Math.abs(zs[iz]! - goal[2])

  const axisBlocked = (a: Vec3, b: Vec3, edgeKey: number): boolean => {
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

  const open = new MinHeap()
  gScore.set(startIdx, 0)
  open.push(startIdx, heuristic(sx, sy, sz))
  let expansions = 0

  while (open.size > 0) {
    const currentIdx = open.pop()!
    if (closed.has(currentIdx)) continue
    closed.add(currentIdx)
    expansions += 1
    if (expansions > MAX_ASTAR_EXPANSIONS) return null
    if (currentIdx === goalIdx) break

    const ix = Math.floor(currentIdx / strideX)
    const rem = currentIdx - ix * strideX
    const iy = Math.floor(rem / strideY)
    const iz = rem - iy * strideY
    const currentPoint: Vec3 = [xs[ix]!, ys[iy]!, zs[iz]!]
    const currentScore = gScore.get(currentIdx)!

    const relax = (
      neighborIdx: number,
      cost: number,
      neighborPoint: Vec3,
      nix: number,
      niy: number,
      niz: number,
      edgeKey: number,
    ) => {
      if (closed.has(neighborIdx)) return
      if (axisBlocked(currentPoint, neighborPoint, edgeKey)) return
      const tentative = currentScore + cost
      if (tentative >= (gScore.get(neighborIdx) ?? Number.POSITIVE_INFINITY)) return
      gScore.set(neighborIdx, tentative)
      cameFrom.set(neighborIdx, currentIdx)
      open.push(neighborIdx, tentative + heuristic(nix, niy, niz))
    }

    if (ix > 0) {
      const nix = ix - 1
      relax(
        currentIdx - strideX,
        xs[ix]! - xs[nix]!,
        [xs[nix]!, ys[iy]!, zs[iz]!],
        nix,
        iy,
        iz,
        currentIdx * 6,
      )
    }
    if (ix < nx - 1) {
      const nix = ix + 1
      relax(
        currentIdx + strideX,
        xs[nix]! - xs[ix]!,
        [xs[nix]!, ys[iy]!, zs[iz]!],
        nix,
        iy,
        iz,
        currentIdx * 6 + 1,
      )
    }
    if (iy > 0) {
      const niy = iy - 1
      relax(
        currentIdx - strideY,
        ys[iy]! - ys[niy]!,
        [xs[ix]!, ys[niy]!, zs[iz]!],
        ix,
        niy,
        iz,
        currentIdx * 6 + 2,
      )
    }
    if (iy < ny - 1) {
      const niy = iy + 1
      relax(
        currentIdx + strideY,
        ys[niy]! - ys[iy]!,
        [xs[ix]!, ys[niy]!, zs[iz]!],
        ix,
        niy,
        iz,
        currentIdx * 6 + 3,
      )
    }
    if (iz > 0) {
      const niz = iz - 1
      relax(
        currentIdx - 1,
        zs[iz]! - zs[niz]!,
        [xs[ix]!, ys[iy]!, zs[niz]!],
        ix,
        iy,
        niz,
        currentIdx * 6 + 4,
      )
    }
    if (iz < nz - 1) {
      const niz = iz + 1
      relax(
        currentIdx + 1,
        zs[niz]! - zs[iz]!,
        [xs[ix]!, ys[iy]!, zs[niz]!],
        ix,
        iy,
        niz,
        currentIdx * 6 + 5,
      )
    }
  }

  if (!cameFrom.has(goalIdx)) return null
  const indices: number[] = []
  let cursor = goalIdx
  while (true) {
    indices.push(cursor)
    if (cursor === startIdx) break
    const previous = cameFrom.get(cursor)
    if (previous === undefined) return null
    cursor = previous
  }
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

const AXIS_ORDERS: Array<[number, number, number]> = [
  [0, 2, 1],
  [2, 0, 1],
  [0, 1, 2],
  [2, 1, 0],
  [1, 0, 2],
  [1, 2, 0],
]

function directLegHits(a: Vec3, b: Vec3, obstacles: AABB[]): boolean {
  for (const box of obstacles) {
    if (axisSegmentHitsBoxInterior(a, b, box)) return true
  }
  return false
}

function buildDirectLeg(a: Vec3, b: Vec3, obstacles: AABB[]): Vec3[] | null {
  if (distance(a, b) < 1e-5) return [a]
  for (const order of AXIS_ORDERS) {
    const points: Vec3[] = [a]
    const current: Vec3 = [a[0], a[1], a[2]]
    let blocked = false
    for (const axis of order) {
      const target = b[axis]!
      if (Math.abs(current[axis]! - target) <= 1e-5) continue
      const next: Vec3 = [current[0], current[1], current[2]]
      next[axis] = target
      if (directLegHits(current, next, obstacles)) {
        blocked = true
        break
      }
      points.push(next)
      current[0] = next[0]
      current[1] = next[1]
      current[2] = next[2]
    }
    if (!blocked) return points
  }
  return null
}

function tryDirectRoute(
  anchors: Vec3[],
  obstacles: AABB[],
): Vec3[] | null {
  const result: Vec3[] = [anchors[0]!]
  for (let index = 0; index < anchors.length - 1; index += 1) {
    const leg = buildDirectLeg(anchors[index]!, anchors[index + 1]!, obstacles)
    if (!leg) return null
    result.push(...leg.slice(1))
  }
  return result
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

function localObstacles(obstacles: AABB[], anchors: Vec3[]): AABB[] {
  if (obstacles.length <= 8) return obstacles
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY
  for (const point of anchors) {
    minX = Math.min(minX, point[0])
    minY = Math.min(minY, point[1])
    minZ = Math.min(minZ, point[2])
    maxX = Math.max(maxX, point[0])
    maxY = Math.max(maxY, point[1])
    maxZ = Math.max(maxZ, point[2])
  }
  minX -= LOCAL_OBSTACLE_MARGIN
  minY -= LOCAL_OBSTACLE_MARGIN
  minZ -= LOCAL_OBSTACLE_MARGIN
  maxX += LOCAL_OBSTACLE_MARGIN
  maxY += LOCAL_OBSTACLE_MARGIN
  maxZ += LOCAL_OBSTACLE_MARGIN
  return obstacles.filter(
    (box) =>
      box.max[0] >= minX &&
      box.min[0] <= maxX &&
      box.max[1] >= minY &&
      box.min[1] <= maxY &&
      box.max[2] >= minZ &&
      box.min[2] <= maxZ,
  )
}

function buildGrids(
  anchors: Vec3[],
  obstacles: AABB[],
  routeBounds: AABB,
  start: Vec3,
  end: Vec3,
): AxisGrids {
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
  return {
    xs: uniqueSorted(xValues),
    ys: uniqueSorted(yValues),
    zs: uniqueSorted(zValues),
  }
}

function routeAnchorsWithObstacles(
  anchors: Vec3[],
  obstacles: AABB[],
  routeBounds: AABB,
  start: Vec3,
  end: Vec3,
): Vec3[] | null {
  if (!anchors.length) return null
  const direct = tryDirectRoute(anchors, obstacles)
  if (direct) return simplifyOrthogonal(direct)

  const grids = buildGrids(anchors, obstacles, routeBounds, start, end)
  const routedPoints: Vec3[] = [anchors[0]!]
  for (let index = 0; index < anchors.length - 1; index += 1) {
    const leg = findOrthogonalLeg(
      anchors[index]!,
      anchors[index + 1]!,
      grids,
      obstacles,
    )
    if (!leg) return null
    routedPoints.push(...leg.slice(1))
  }
  return simplifyOrthogonal(routedPoints)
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
 * Routes an edge as an obstacle-free orthogonal polyline. Nodes are inflated
 * by clearance; the fast path tests simple orthogonal connectors first and
 * falls back to a sparse A* restricted to nearby obstacles.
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

  const attemptRoute = (
    clearance: number,
    lead: number,
  ): Vec3[] | null => {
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

    const allObstacles = nodes.map((node) =>
      expandAABB(nodeBounds(node), clearance),
    )
    const nearby = localObstacles(allObstacles, anchors)
    if (nearby.length < allObstacles.length) {
      const localRoute = routeAnchorsWithObstacles(anchors, nearby, routeBounds, start, end)
      if (localRoute) {
        const excluded = allObstacles.filter((box) => !nearby.includes(box))
        if (!polylineHitsAnyBox(localRoute, excluded)) {
          return simplifyOrthogonal([start, ...localRoute, end])
        }
      }
    }
    const globalRoute = routeAnchorsWithObstacles(anchors, allObstacles, routeBounds, start, end)
    if (!globalRoute) return null
    return simplifyOrthogonal([start, ...globalRoute, end])
  }

  let points = attemptRoute(EDGE_ROUTE_CLEARANCE, EDGE_ENDPOINT_LEAD)
  if (!points) {
    // Nodes can legally sit only 0.2 apart; retry with a tighter clearance so
    // facing ports still get a straight, non-clipping route through the gap.
    points = attemptRoute(0.09, 0.09)
  }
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
