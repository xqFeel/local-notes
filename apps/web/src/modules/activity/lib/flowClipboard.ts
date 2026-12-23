import {
  activityNodeSize,
  type ActivityEdge,
  type ActivityFrame,
  type ActivityNode,
} from '../store/activityStore'

export const FLOW_CLIPBOARD_KIND = 'local-notes.flow-clipboard'
export const FLOW_CLIPBOARD_PREFIX = 'LOCAL_NOTES_FLOW_CLIPBOARD:'

export interface FlowClipboardData {
  kind: typeof FLOW_CLIPBOARD_KIND
  version: 1
  frames: ActivityFrame[]
  nodes: ActivityNode[]
  edges: ActivityEdge[]
}

export interface ClipboardBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
  centerX: number
  centerY: number
}

export function buildClipboardPayload(
  frames: ActivityFrame[],
  nodes: ActivityNode[],
  edges: ActivityEdge[],
  selectedIds: Set<string>,
): FlowClipboardData | null {
  const frameMap = new Map(frames.map((frame) => [frame.id, frame]))
  const selectedFrames = frames.filter((frame) => selectedIds.has(frame.id))
  const selectedFrameIds = new Set(selectedFrames.map((frame) => frame.id))
  const copiedNodes = nodes.filter(
    (node) =>
      selectedIds.has(node.id) ||
      (node.parentId !== undefined && selectedFrameIds.has(node.parentId)),
  )
  if (!selectedFrames.length && !copiedNodes.length) return null
  const copiedNodeIds = new Set(copiedNodes.map((node) => node.id))
  const copiedEdges = edges.filter(
    (edge) => copiedNodeIds.has(edge.source) && copiedNodeIds.has(edge.target),
  )
  const clonedNodes = copiedNodes.map((node) => {
    const parent = node.parentId ? frameMap.get(node.parentId) : undefined
    const parentCopied = node.parentId !== undefined && selectedFrameIds.has(node.parentId)
    return {
      ...node,
      parentId: parentCopied ? node.parentId : undefined,
      x: parentCopied ? node.x : (parent?.x ?? 0) + node.x,
      y: parentCopied ? node.y : (parent?.y ?? 0) + node.y,
      tabs: node.tabs?.map((tab) => ({ ...tab })),
      termRef: node.termRef ? { ...node.termRef } : undefined,
    }
  })
  return {
    kind: FLOW_CLIPBOARD_KIND,
    version: 1,
    frames: selectedFrames.map((frame) => ({ ...frame })),
    nodes: clonedNodes,
    edges: copiedEdges.map((edge) => ({ ...edge })),
  }
}

export function getClipboardBounds(data: FlowClipboardData): ClipboardBounds {
  const frameMap = new Map(data.frames.map((frame) => [frame.id, frame]))
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const frame of data.frames) {
    minX = Math.min(minX, frame.x)
    minY = Math.min(minY, frame.y)
    maxX = Math.max(maxX, frame.x + frame.width)
    maxY = Math.max(maxY, frame.y + frame.height)
  }
  for (const node of data.nodes) {
    const parent = node.parentId ? frameMap.get(node.parentId) : undefined
    const x = (parent?.x ?? 0) + node.x
    const y = (parent?.y ?? 0) + node.y
    const size = activityNodeSize(node)
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x + size.width)
    maxY = Math.max(maxY, y + size.height)
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, centerX: 0, centerY: 0 }
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  }
}

export function serializeClipboardData(data: FlowClipboardData): string {
  return `${FLOW_CLIPBOARD_PREFIX}${JSON.stringify(data)}`
}

export function parseClipboardData(text: string): FlowClipboardData | null {
  if (!text || !text.startsWith(FLOW_CLIPBOARD_PREFIX)) return null
  try {
    const raw = JSON.parse(text.slice(FLOW_CLIPBOARD_PREFIX.length)) as unknown
    if (!raw || typeof raw !== 'object') return null
    const record = raw as Partial<FlowClipboardData>
    if (
      record.kind !== FLOW_CLIPBOARD_KIND ||
      record.version !== 1 ||
      !Array.isArray(record.frames) ||
      !Array.isArray(record.nodes) ||
      !Array.isArray(record.edges)
    ) {
      return null
    }
    return record as FlowClipboardData
  } catch {
    return null
  }
}

export async function writeClipboardData(data: FlowClipboardData): Promise<void> {
  const text = serializeClipboardData(data)
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Permission/secure-context failures keep the in-memory clipboard usable.
    }
  }
}

export async function readClipboardData(): Promise<FlowClipboardData | null> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) return null
  try {
    const text = await navigator.clipboard.readText()
    return parseClipboardData(text)
  } catch {
    return null
  }
}
