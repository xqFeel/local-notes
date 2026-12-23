import type { ConnectHandle } from './edgeAnchors'

export interface RoutingPoint {
  x: number
  y: number
}

export interface RoutingBox {
  id?: string
  x: number
  y: number
  width: number
  height: number
}

export interface AvoidRouteInput {
  sourceBox: RoutingBox
  sourceHandle: ConnectHandle
  targetBox: RoutingBox
  targetHandle: ConnectHandle
  obstacles?: RoutingBox[]
  sourceId?: string
  targetId?: string
  margin?: number
  stub?: number
}

export interface AvoidRouteResult {
  points: RoutingPoint[]
  path: string
  labelX: number
  labelY: number
}

interface InflatedBox {
  x1: number
  y1: number
  x2: number
  y2: number
}

const DEFAULT_MARGIN = 12
const DEFAULT_STUB = 18
const CORNER_RADIUS = 8

function sideDirection(handle: ConnectHandle): RoutingPoint {
  if (handle === 'connect-top') return { x: 0, y: -1 }
  if (handle === 'connect-right') return { x: 1, y: 0 }
  if (handle === 'connect-bottom') return { x: 0, y: 1 }
  return { x: -1, y: 0 }
}

function sidePoint(box: RoutingBox, handle: ConnectHandle): RoutingPoint {
  if (handle === 'connect-top') return { x: box.x + box.width / 2, y: box.y }
  if (handle === 'connect-right') return { x: box.x + box.width, y: box.y + box.height / 2 }
  if (handle === 'connect-bottom') return { x: box.x + box.width / 2, y: box.y + box.height }
  return { x: box.x, y: box.y + box.height / 2 }
}

function offsetPoint(point: RoutingPoint, direction: RoutingPoint, distance: number): RoutingPoint {
  return {
    x: point.x + direction.x * distance,
    y: point.y + direction.y * distance,
  }
}

function inflate(box: RoutingBox, margin: number): InflatedBox {
  return {
    x1: box.x - margin,
    y1: box.y - margin,
    x2: box.x + box.width + margin,
    y2: box.y + box.height + margin,
  }
}

function strictlyInside(point: RoutingPoint, box: InflatedBox): boolean {
  return (
    point.x > box.x1 &&
    point.x < box.x2 &&
    point.y > box.y1 &&
    point.y < box.y2
  )
}

function pickStub(
  sourcePort: RoutingPoint,
  sourceDir: RoutingPoint,
  targetPort: RoutingPoint,
  targetDir: RoutingPoint,
  obstacles: InflatedBox[],
  preferred: number,
): number {
  for (const stub of [preferred, 12, 6, 0]) {
    const start = offsetPoint(sourcePort, sourceDir, stub)
    const end = offsetPoint(targetPort, targetDir, stub)
    if (!obstacles.some((box) => strictlyInside(start, box) || strictlyInside(end, box))) {
      return stub
    }
  }
  return preferred
}

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b)
}

function lowerBoundIndex(values: number[], target: number): number {
  let low = 0
  let high = values.length - 1
  while (low < high) {
    const mid = (low + high) >> 1
    if (values[mid] < target) low = mid + 1
    else high = mid
  }
  return low
}

function simplifyPoints(points: RoutingPoint[]): RoutingPoint[] {
  const deduped: RoutingPoint[] = []
  for (const point of points) {
    const last = deduped[deduped.length - 1]
    if (!last || Math.abs(last.x - point.x) > 0.01 || Math.abs(last.y - point.y) > 0.01) {
      deduped.push(point)
    }
  }
  if (deduped.length <= 2) return deduped
  const simplified: RoutingPoint[] = [deduped[0]]
  for (let index = 1; index < deduped.length - 1; index += 1) {
    const prev = simplified[simplified.length - 1]
    const current = deduped[index]
    const next = deduped[index + 1]
    const collinear =
      (Math.abs(prev.x - current.x) <= 0.01 && Math.abs(current.x - next.x) <= 0.01) ||
      (Math.abs(prev.y - current.y) <= 0.01 && Math.abs(current.y - next.y) <= 0.01)
    if (!collinear) simplified.push(current)
  }
  simplified.push(deduped[deduped.length - 1])
  return simplified
}

function fallbackPath(
  sourcePort: RoutingPoint,
  start: RoutingPoint,
  end: RoutingPoint,
  targetPort: RoutingPoint,
): RoutingPoint[] {
  return simplifyPoints([
    sourcePort,
    start,
    { x: end.x, y: start.y },
    end,
    targetPort,
  ])
}

function routeOnGrid(
  start: RoutingPoint,
  end: RoutingPoint,
  obstacles: InflatedBox[],
): RoutingPoint[] | null {
  if (Math.abs(start.x - end.x) <= 0.01 && Math.abs(start.y - end.y) <= 0.01) {
    return [start]
  }
  const xs = uniqueSorted([
    start.x,
    end.x,
    ...obstacles.flatMap((box) => [box.x1, box.x2]),
  ])
  const ys = uniqueSorted([
    start.y,
    end.y,
    ...obstacles.flatMap((box) => [box.y1, box.y2]),
  ])
  const cols = xs.length
  const rows = ys.length
  const startI = lowerBoundIndex(xs, start.x)
  const startJ = lowerBoundIndex(ys, start.y)
  const endI = lowerBoundIndex(xs, end.x)
  const endJ = lowerBoundIndex(ys, end.y)

  // Horizontal edges for each row (between adjacent x coordinates).
  const rowBlocked: Uint8Array[] = Array.from({ length: rows }, () => new Uint8Array(Math.max(0, cols - 1)))
  for (const box of obstacles) {
    const ix1 = lowerBoundIndex(xs, box.x1)
    const ix2 = lowerBoundIndex(xs, box.x2)
    for (let row = 0; row < rows; row += 1) {
      const y = ys[row]
      if (!(y > box.y1 && y < box.y2)) continue
      for (let i = ix1; i < ix2 && i < cols - 1; i += 1) {
        rowBlocked[row][i] = 1
      }
    }
  }

  // Vertical edges for each column (between adjacent y coordinates).
  const colBlocked: Uint8Array[] = Array.from({ length: cols }, () => new Uint8Array(Math.max(0, rows - 1)))
  for (const box of obstacles) {
    const iy1 = lowerBoundIndex(ys, box.y1)
    const iy2 = lowerBoundIndex(ys, box.y2)
    for (let col = 0; col < cols; col += 1) {
      const x = xs[col]
      if (!(x > box.x1 && x < box.x2)) continue
      for (let j = iy1; j < iy2 && j < rows - 1; j += 1) {
        colBlocked[col][j] = 1
      }
    }
  }

  const total = cols * rows
  const startNode = startJ * cols + startI
  const endNode = endJ * cols + endI
  const gScore = new Float64Array(total)
  gScore.fill(Number.POSITIVE_INFINITY)
  const cameFrom = new Int32Array(total)
  cameFrom.fill(-1)
  const closed = new Uint8Array(total)
  const heapNodes: number[] = []
  const heapScores: number[] = []

  const heuristic = (index: number) => {
    const i = index % cols
    const j = Math.floor(index / cols)
    return Math.abs(xs[i] - end.x) + Math.abs(ys[j] - end.y)
  }

  const push = (node: number, score: number) => {
    let index = heapNodes.length
    heapNodes.push(node)
    heapScores.push(score)
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (heapScores[parent] <= score) break
      heapNodes[index] = heapNodes[parent]
      heapScores[index] = heapScores[parent]
      index = parent
    }
    heapNodes[index] = node
    heapScores[index] = score
  }

  const pop = (): number | null => {
    if (!heapNodes.length) return null
    const result = heapNodes[0]
    const lastNode = heapNodes.pop() as number
    const lastScore = heapScores.pop() as number
    if (heapNodes.length) {
      let index = 0
      const length = heapNodes.length
      while (true) {
        const left = index * 2 + 1
        if (left >= length) break
        const right = left + 1
        const smallest =
          right < length && heapScores[right] < heapScores[left] ? right : left
        if (heapScores[smallest] >= lastScore) break
        heapNodes[index] = heapNodes[smallest]
        heapScores[index] = heapScores[smallest]
        index = smallest
      }
      heapNodes[index] = lastNode
      heapScores[index] = lastScore
    }
    return result
  }

  gScore[startNode] = 0
  push(startNode, heuristic(startNode))

  while (heapNodes.length) {
    const current = pop()
    if (current === null) break
    if (closed[current]) continue
    if (current === endNode) {
      const reversed: number[] = [current]
      let cursor = current
      while (cameFrom[cursor] >= 0) {
        cursor = cameFrom[cursor]
        reversed.push(cursor)
      }
      reversed.reverse()
      return reversed.map((node) => ({
        x: xs[node % cols],
        y: ys[Math.floor(node / cols)],
      }))
    }
    closed[current] = 1
    const i = current % cols
    const j = Math.floor(current / cols)
    const neighbors: Array<{ node: number; cost: number }> = []
    if (i > 0 && !rowBlocked[j][i - 1]) {
      neighbors.push({ node: current - 1, cost: xs[i] - xs[i - 1] })
    }
    if (i < cols - 1 && !rowBlocked[j][i]) {
      neighbors.push({ node: current + 1, cost: xs[i + 1] - xs[i] })
    }
    if (j > 0 && !colBlocked[i][j - 1]) {
      const node = current - cols
      neighbors.push({ node, cost: ys[j] - ys[j - 1] })
    }
    if (j < rows - 1 && !colBlocked[i][j]) {
      const node = current + cols
      neighbors.push({ node, cost: ys[j + 1] - ys[j] })
    }
    for (const neighbor of neighbors) {
      if (closed[neighbor.node]) continue
      const tentative = gScore[current] + neighbor.cost
      if (tentative + 1e-6 < gScore[neighbor.node]) {
        gScore[neighbor.node] = tentative
        cameFrom[neighbor.node] = current
        push(neighbor.node, tentative + heuristic(neighbor.node))
      }
    }
  }
  return null
}

export function pointsToRoundedPath(points: RoutingPoint[], radius = CORNER_RADIUS): string {
  if (!points.length) return ''
  if (points.length === 1) {
    return `M ${points[0].x} ${points[0].y}`
  }
  let path = `M ${points[0].x} ${points[0].y}`
  for (let index = 1; index < points.length - 1; index += 1) {
    const prev = points[index - 1]
    const current = points[index]
    const next = points[index + 1]
    const inLength = Math.hypot(current.x - prev.x, current.y - prev.y)
    const outLength = Math.hypot(next.x - current.x, next.y - current.y)
    const corner = Math.min(radius, inLength / 2, outLength / 2)
    if (corner < 0.5) {
      path += ` L ${current.x} ${current.y}`
      continue
    }
    const before = {
      x: current.x + ((prev.x - current.x) / inLength) * corner,
      y: current.y + ((prev.y - current.y) / inLength) * corner,
    }
    const after = {
      x: current.x + ((next.x - current.x) / outLength) * corner,
      y: current.y + ((next.y - current.y) / outLength) * corner,
    }
    path += ` L ${before.x} ${before.y} Q ${current.x} ${current.y} ${after.x} ${after.y}`
  }
  const last = points[points.length - 1]
  path += ` L ${last.x} ${last.y}`
  return path
}

export function getPolylineMidpoint(points: RoutingPoint[]): RoutingPoint {
  if (!points.length) return { x: 0, y: 0 }
  if (points.length === 1) return points[0]
  let totalLength = 0
  for (let index = 1; index < points.length; index += 1) {
    totalLength += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    )
  }
  let remaining = totalLength / 2
  for (let index = 1; index < points.length; index += 1) {
    const prev = points[index - 1]
    const current = points[index]
    const length = Math.hypot(current.x - prev.x, current.y - prev.y)
    if (remaining <= length && length > 0) {
      const ratio = remaining / length
      return {
        x: prev.x + (current.x - prev.x) * ratio,
        y: prev.y + (current.y - prev.y) * ratio,
      }
    }
    remaining -= length
  }
  return points[points.length - 1]
}

/**
 * Orthogonal obstacle-avoiding route between two node handles. Uses a
 * coordinate-compressed A* grid built from obstacle boundaries plus the two
 * stub points, so routing stays exact without rasterizing the whole canvas.
 */
export function computeAvoidRoute(input: AvoidRouteInput): AvoidRouteResult {
  const margin = input.margin ?? DEFAULT_MARGIN
  const obstacles = (input.obstacles ?? [])
    .filter(
      (box) =>
        box.id === undefined ||
        (box.id !== input.sourceId && box.id !== input.targetId),
    )
    .map((box) => inflate(box, margin))

  const sourcePort = sidePoint(input.sourceBox, input.sourceHandle)
  const targetPort = sidePoint(input.targetBox, input.targetHandle)
  const sourceDir = sideDirection(input.sourceHandle)
  const targetDir = sideDirection(input.targetHandle)
  const stub = pickStub(
    sourcePort,
    sourceDir,
    targetPort,
    targetDir,
    obstacles,
    input.stub ?? DEFAULT_STUB,
  )
  const start = offsetPoint(sourcePort, sourceDir, stub)
  const end = offsetPoint(targetPort, targetDir, stub)

  const routed = routeOnGrid(start, end, obstacles)
  const gridPoints = routed ?? fallbackPath(sourcePort, start, end, targetPort).slice(1, -1)
  const points = simplifyPoints([sourcePort, ...gridPoints, targetPort])
  const label = getPolylineMidpoint(points)
  return {
    points,
    path: pointsToRoundedPath(points),
    labelX: label.x,
    labelY: label.y,
  }
}
