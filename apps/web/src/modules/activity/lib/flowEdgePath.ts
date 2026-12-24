export interface PathPoint {
  x: number
  y: number
}

export const MIN_LABEL_T = 0.04
export const MAX_LABEL_T = 0.96

function createPathElement(path: string): SVGPathElement | null {
  if (typeof document === 'undefined' || !path) return null
  const element = document.createElementNS(
    'http://www.w3.org/2000/svg',
    'path',
  ) as SVGPathElement
  element.setAttribute('d', path)
  return element
}

export function clampLabelT(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.min(MAX_LABEL_T, Math.max(MIN_LABEL_T, value))
}

export function pointAtPathT(path: string, t: number): PathPoint | null {
  const element = createPathElement(path)
  if (!element) return null
  try {
    const length = element.getTotalLength()
    if (!Number.isFinite(length) || length <= 0) return null
    const point = element.getPointAtLength(length * clampLabelT(t))
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null
    return { x: point.x, y: point.y }
  } catch {
    return null
  }
}

export function nearestPointOnPath(
  path: string,
  target: PathPoint,
  samples = 64,
): { t: number; x: number; y: number } | null {
  const element = createPathElement(path)
  if (!element) return null
  try {
    const length = element.getTotalLength()
    if (!Number.isFinite(length) || length <= 0) return null
    let bestT = 0.5
    let bestX = 0
    let bestY = 0
    let bestDistance = Number.POSITIVE_INFINITY
    for (let index = 0; index <= samples; index += 1) {
      const t = index / samples
      const point = element.getPointAtLength(length * t)
      const dx = point.x - target.x
      const dy = point.y - target.y
      const distance = dx * dx + dy * dy
      if (distance < bestDistance) {
        bestDistance = distance
        bestT = t
        bestX = point.x
        bestY = point.y
      }
    }
    return { t: clampLabelT(bestT), x: bestX, y: bestY }
  } catch {
    return null
  }
}
