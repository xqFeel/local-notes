export interface ResizeRect {
  x: number
  y: number
  width: number
  height: number
}

export interface ResizeSnapTarget extends ResizeRect {
  id?: string
}

export interface ResizeSnapInput {
  start: ResizeRect
  proposed: ResizeRect
  targets: readonly ResizeSnapTarget[]
  threshold: number
  minWidth?: number
  minHeight?: number
}

export interface ResizeSnapResult {
  rect: ResizeRect
  linesX: number[]
  linesY: number[]
}

const EDGE_EPSILON = 0.5

function nearestLine(
  value: number,
  targets: readonly ResizeSnapTarget[],
  axis: 'x' | 'y',
  threshold: number,
): { diff: number; line: number } | null {
  let best: { diff: number; line: number } | null = null
  for (const target of targets) {
    const start = axis === 'x' ? target.x : target.y
    const size = axis === 'x' ? target.width : target.height
    for (const line of [start, start + size / 2, start + size]) {
      const diff = line - value
      if (Math.abs(diff) > threshold) continue
      if (!best || Math.abs(diff) < Math.abs(best.diff)) {
        best = { diff, line }
      }
    }
  }
  return best
}

/**
 * Snap the moving edges of a resize rectangle to nearby node/frame edges and
 * centers. Accepts absolute flow rectangles and returns the snapped rectangle
 * plus guide lines (flow coordinates) for visualization.
 */
export function snapResizeRect(input: ResizeSnapInput): ResizeSnapResult {
  const { start, proposed: raw, targets, threshold } = input
  const minWidth = input.minWidth ?? 1
  const minHeight = input.minHeight ?? 1
  const proposed: ResizeRect = { ...raw }
  const linesX: number[] = []
  const linesY: number[] = []

  const leftMoved = Math.abs(raw.x - start.x) > EDGE_EPSILON
  const rightMoved =
    Math.abs(raw.x + raw.width - (start.x + start.width)) > EDGE_EPSILON
  const topMoved = Math.abs(raw.y - start.y) > EDGE_EPSILON
  const bottomMoved =
    Math.abs(raw.y + raw.height - (start.y + start.height)) > EDGE_EPSILON

  if (leftMoved && !rightMoved) {
    const match = nearestLine(raw.x, targets, 'x', threshold)
    if (match) {
      const width = raw.x + raw.width - match.line
      if (width >= minWidth) {
        proposed.x = match.line
        proposed.width = width
        linesX.push(match.line)
      }
    }
  } else if (rightMoved && !leftMoved) {
    const match = nearestLine(raw.x + raw.width, targets, 'x', threshold)
    if (match) {
      const width = match.line - raw.x
      if (width >= minWidth) {
        proposed.width = width
        linesX.push(match.line)
      }
    }
  }

  if (topMoved && !bottomMoved) {
    const match = nearestLine(raw.y, targets, 'y', threshold)
    if (match) {
      const height = raw.y + raw.height - match.line
      if (height >= minHeight) {
        proposed.y = match.line
        proposed.height = height
        linesY.push(match.line)
      }
    }
  } else if (bottomMoved && !topMoved) {
    const match = nearestLine(raw.y + raw.height, targets, 'y', threshold)
    if (match) {
      const height = match.line - raw.y
      if (height >= minHeight) {
        proposed.height = height
        linesY.push(match.line)
      }
    }
  }

  return { rect: proposed, linesX, linesY }
}
