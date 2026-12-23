import {
  activityNodeSize,
  type ActivityEdge,
  type ActivityFrame,
  type ActivityNode,
} from '../store/activityStore'

export interface LayoutUpdate {
  id: string
  x: number
  y: number
}

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'
export type DistributeAxis = 'horizontal' | 'vertical'

interface Box {
  node: ActivityNode
  frame: ActivityFrame | undefined
  absX: number
  absY: number
  width: number
  height: number
}

function toBox(node: ActivityNode, frameMap: Map<string, ActivityFrame>): Box {
  const frame = node.parentId ? frameMap.get(node.parentId) : undefined
  const size = activityNodeSize(node)
  return {
    node,
    frame,
    absX: (frame?.x ?? 0) + node.x,
    absY: (frame?.y ?? 0) + node.y,
    width: size.width,
    height: size.height,
  }
}

function toRelative(box: Box, absX: number, absY: number): LayoutUpdate {
  return {
    id: box.node.id,
    x: Math.round(absX - (box.frame?.x ?? 0)),
    y: Math.round(absY - (box.frame?.y ?? 0)),
  }
}

export function computeAlignmentUpdates(
  selected: ActivityNode[],
  frameMap: Map<string, ActivityFrame>,
  mode: AlignMode,
): LayoutUpdate[] {
  if (selected.length < 2) return []
  const boxes = selected.map((node) => toBox(node, frameMap))
  const left = Math.min(...boxes.map((box) => box.absX))
  const right = Math.max(...boxes.map((box) => box.absX + box.width))
  const top = Math.min(...boxes.map((box) => box.absY))
  const bottom = Math.max(...boxes.map((box) => box.absY + box.height))
  const centerX = (left + right) / 2
  const centerY = (top + bottom) / 2
  return boxes.map((box) => {
    let absX = box.absX
    let absY = box.absY
    if (mode === 'left') absX = left
    else if (mode === 'hcenter') absX = centerX - box.width / 2
    else if (mode === 'right') absX = right - box.width
    else if (mode === 'top') absY = top
    else if (mode === 'vcenter') absY = centerY - box.height / 2
    else if (mode === 'bottom') absY = bottom - box.height
    return toRelative(box, absX, absY)
  })
}

export function computeDistributeUpdates(
  selected: ActivityNode[],
  frameMap: Map<string, ActivityFrame>,
  axis: DistributeAxis,
): LayoutUpdate[] {
  if (selected.length < 2) return []
  const boxes = selected.map((node) => toBox(node, frameMap))
  if (axis === 'horizontal') {
    boxes.sort(
      (a, b) => a.absX + a.width / 2 - (b.absX + b.width / 2),
    )
    const first = boxes[0]
    const last = boxes[boxes.length - 1]
    const totalWidth = boxes.reduce((sum, box) => sum + box.width, 0)
    const span = last.absX + last.width - first.absX
    const gap = boxes.length > 2 ? (span - totalWidth) / (boxes.length - 1) : 0
    let cursor = first.absX
    return boxes.map((box) => {
      const update = toRelative(box, cursor, box.absY)
      cursor += box.width + gap
      return update
    })
  }
  boxes.sort((a, b) => a.absY + a.height / 2 - (b.absY + b.height / 2))
  const first = boxes[0]
  const last = boxes[boxes.length - 1]
  const totalHeight = boxes.reduce((sum, box) => sum + box.height, 0)
  const span = last.absY + last.height - first.absY
  const gap = boxes.length > 2 ? (span - totalHeight) / (boxes.length - 1) : 0
  let cursor = first.absY
  return boxes.map((box) => {
    const update = toRelative(box, box.absX, cursor)
    cursor += box.height + gap
    return update
  })
}

export function computeGridUpdates(
  selected: ActivityNode[],
  frameMap: Map<string, ActivityFrame>,
): LayoutUpdate[] {
  if (selected.length < 2) return []
  const boxes = selected.map((node) => toBox(node, frameMap))
  boxes.sort((a, b) => a.absY - b.absY || a.absX - b.absX)
  const columns = Math.max(1, Math.ceil(Math.sqrt(boxes.length)))
  const startX = Math.min(...boxes.map((box) => box.absX))
  const startY = Math.min(...boxes.map((box) => box.absY))
  const columnWidths: number[] = []
  const rowHeights: number[] = []
  boxes.forEach((box, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    columnWidths[column] = Math.max(columnWidths[column] ?? 0, box.width)
    rowHeights[row] = Math.max(rowHeights[row] ?? 0, box.height)
  })
  const gapX = 48
  const gapY = 32
  const columnX: number[] = []
  let x = startX
  for (let column = 0; column < columns; column += 1) {
    columnX[column] = x
    x += (columnWidths[column] ?? 0) + gapX
  }
  const rowY: number[] = []
  let y = startY
  for (let row = 0; row < rowHeights.length; row += 1) {
    rowY[row] = y
    y += (rowHeights[row] ?? 0) + gapY
  }
  return boxes.map((box, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    return toRelative(box, columnX[column] ?? startX, rowY[row] ?? startY)
  })
}

/** Layered top-down layout inside one frame. Returns frame-relative positions. */
export function computeFrameLayout(
  frame: ActivityFrame,
  nodes: ActivityNode[],
  edges: ActivityEdge[],
): LayoutUpdate[] {
  const inFrame = nodes.filter((node) => node.parentId === frame.id)
  if (inFrame.length < 2) return []
  const idSet = new Set(inFrame.map((node) => node.id))
  const relevantEdges = edges.filter(
    (edge) =>
      idSet.has(edge.source) &&
      idSet.has(edge.target) &&
      edge.source !== edge.target,
  )
  const outgoing = new Map<string, string[]>()
  const incomingCount = new Map<string, number>()
  for (const node of inFrame) {
    outgoing.set(node.id, [])
    incomingCount.set(node.id, 0)
  }
  for (const edge of relevantEdges) {
    outgoing.get(edge.source)?.push(edge.target)
    incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1)
  }
  const layer = new Map<string, number>()
  const queue: string[] = []
  for (const node of inFrame) {
    if ((incomingCount.get(node.id) ?? 0) === 0) {
      layer.set(node.id, 0)
      queue.push(node.id)
    }
  }
  const processed = new Set<string>()
  while (queue.length) {
    const id = queue.shift() as string
    if (processed.has(id)) continue
    processed.add(id)
    const currentLayer = layer.get(id) ?? 0
    for (const next of outgoing.get(id) ?? []) {
      layer.set(next, Math.max(layer.get(next) ?? 0, currentLayer + 1))
      const remaining = (incomingCount.get(next) ?? 1) - 1
      incomingCount.set(next, remaining)
      if (remaining <= 0) queue.push(next)
    }
  }
  let maxLayer = Math.max(0, ...layer.values())
  // Place cyclic/unreachable nodes on the last layer instead of dropping them.
  for (const node of inFrame) {
    if (!processed.has(node.id)) {
      maxLayer += 1
      layer.set(node.id, maxLayer)
    }
  }
  const layers = new Map<number, ActivityNode[]>()
  const nodeById = new Map(inFrame.map((node) => [node.id, node]))
  for (const node of inFrame) {
    const index = layer.get(node.id) ?? 0
    const group = layers.get(index) ?? []
    group.push(node)
    layers.set(index, group)
  }
  const contentLeft = 16
  const contentTop = 56
  const contentWidth = Math.max(160, frame.width - 32)
  const gapX = 36
  const gapY = 56
  const updates: LayoutUpdate[] = []
  let cursorY = contentTop
  const sortedLayerIndexes = [...layers.keys()].sort((a, b) => a - b)
  for (const layerIndex of sortedLayerIndexes) {
    const row = layers.get(layerIndex) ?? []
    row.sort((a, b) => {
      const aIncoming = relevantEdges
        .filter((edge) => edge.target === a.id)
        .map((edge) => nodeById.get(edge.source))
        .filter((node): node is ActivityNode => Boolean(node))
      const bIncoming = relevantEdges
        .filter((edge) => edge.target === b.id)
        .map((edge) => nodeById.get(edge.source))
        .filter((node): node is ActivityNode => Boolean(node))
      const avg = (list: ActivityNode[], fallback: ActivityNode) =>
        list.length
          ? list.reduce((sum, node) => sum + node.x, 0) / list.length
          : fallback.x
      return avg(aIncoming, a) - avg(bIncoming, b)
    })
    const sizes = row.map((node) => activityNodeSize(node))
    const totalWidth =
      sizes.reduce((sum, size) => sum + size.width, 0) +
      Math.max(0, row.length - 1) * gapX
    let cursorX = contentLeft + Math.max(0, (contentWidth - totalWidth) / 2)
    const rowHeight = Math.max(...sizes.map((size) => size.height))
    row.forEach((node, index) => {
      const size = sizes[index] ?? activityNodeSize(node)
      updates.push({
        id: node.id,
        x: Math.round(cursorX),
        y: Math.round(cursorY + (rowHeight - size.height) / 2),
      })
      cursorX += size.width + gapX
    })
    cursorY += rowHeight + gapY
  }
  return updates
}
