import type { Vec3 } from '../model/geometry'

export const LINE_CORNER_RADIUS = 0.22
export const EDGE_LINE_WIDTH = 3
export const EDGE_LINE_HOVER_WIDTH = 3.8
export const EDGE_LINE_SELECTED_WIDTH = 4.6
export const EDGE_FLOW_WIDTH = 4.6
export const EDGE_FLOW_SELECTED_WIDTH = 5.6
export const FLOW_DASH_SIZE = 0.32
export const FLOW_GAP_SIZE = 1.05
export const FLOW_LINE_SPEED = 1.65

const CORNER_SEGMENTS = 5

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
}

function appendUnique(points: Vec3[], point: Vec3): void {
  const previous = points[points.length - 1]
  if (previous && distance(previous, point) < 1e-4) return
  points.push(point)
}

/**
 * Samples a route into a smooth Bezier-smoothed polyline. Straight segments
 * stay as two endpoints; only right-angle corners add a few quadratic Bezier
 * samples, keeping vertex count low for Line2 rendering.
 */
export function sampleRoundedPath(points: Vec3[], radius: number): Vec3[] {
  const vectors: Vec3[] = []
  for (const point of points) {
    const previous = vectors[vectors.length - 1]
    if (!previous || distance(previous, point) > 1e-4) {
      vectors.push([point[0], point[1], point[2]])
    }
  }
  if (vectors.length < 3) {
    return vectors.length ? vectors : points
  }

  const sampled: Vec3[] = [[vectors[0]![0], vectors[0]![1], vectors[0]![2]]]
  let lastAdded = sampled[0]!

  for (let index = 1; index < vectors.length - 1; index += 1) {
    const previous = vectors[index - 1]!
    const current = vectors[index]!
    const next = vectors[index + 1]!
    const inX = current[0] - previous[0]
    const inY = current[1] - previous[1]
    const inZ = current[2] - previous[2]
    const outX = next[0] - current[0]
    const outY = next[1] - current[1]
    const outZ = next[2] - current[2]
    const inLength = Math.hypot(inX, inY, inZ)
    const outLength = Math.hypot(outX, outY, outZ)
    if (inLength < 1e-4 || outLength < 1e-4) continue

    const inUnit: Vec3 = [inX / inLength, inY / inLength, inZ / inLength]
    const outUnit: Vec3 = [outX / outLength, outY / outLength, outZ / outLength]
    const availableIn =
      (current[0] - lastAdded[0]) * inUnit[0] +
      (current[1] - lastAdded[1]) * inUnit[1] +
      (current[2] - lastAdded[2]) * inUnit[2]
    const trim = Math.max(
      0,
      Math.min(
        radius,
        inLength * 0.42,
        outLength * 0.42,
        Math.max(0, availableIn) * 0.95,
      ),
    )

    if (trim < 1e-3) {
      appendUnique(sampled, current)
      lastAdded = sampled[sampled.length - 1]!
      continue
    }

    const cornerStart: Vec3 = [
      current[0] - inUnit[0] * trim,
      current[1] - inUnit[1] * trim,
      current[2] - inUnit[2] * trim,
    ]
    const cornerEnd: Vec3 = [
      current[0] + outUnit[0] * trim,
      current[1] + outUnit[1] * trim,
      current[2] + outUnit[2] * trim,
    ]
    appendUnique(sampled, cornerStart)
    for (let step = 1; step <= CORNER_SEGMENTS; step += 1) {
      const t = step / CORNER_SEGMENTS
      const inverse = 1 - t
      const weightStart = inverse * inverse
      const weightControl = 2 * inverse * t
      const weightEnd = t * t
      appendUnique(sampled, [
        weightStart * cornerStart[0] +
          weightControl * current[0] +
          weightEnd * cornerEnd[0],
        weightStart * cornerStart[1] +
          weightControl * current[1] +
          weightEnd * cornerEnd[1],
        weightStart * cornerStart[2] +
          weightControl * current[2] +
          weightEnd * cornerEnd[2],
      ])
    }
    lastAdded = sampled[sampled.length - 1]!
  }

  appendUnique(sampled, vectors[vectors.length - 1]!)
  return sampled.length >= 2 ? sampled : vectors
}
