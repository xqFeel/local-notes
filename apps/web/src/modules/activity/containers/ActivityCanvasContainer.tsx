import '@xyflow/react/dist/style.css'

import {
  applyEdgeChanges,
  applyNodeChanges,
  ConnectionLineType,
  ConnectionMode,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useNodesInitialized,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeTypes,
  type NodeTypes,
  type OnBeforeDelete,
  type OnEdgesChange,
  type OnNodeDrag,
  type OnNodesChange,
  type OnReconnect,
  type NodeMouseHandler,
} from '@xyflow/react'
import { DND_MIME } from '@local-notes/shared'
import clsx from 'clsx'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ForwardedRef,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { ActivityDock } from '../components/ActivityDock'
import { ActivityEdgePopover } from '../components/ActivityEdgePopover'
import { ActivityNodePopover } from '../components/ActivityNodePopover'
import { AvoidEdge } from '../components/AvoidEdge'
import { FlowZoomBar } from '../components/FlowZoomBar'
import { ActivityFrameNodeContainer } from './ActivityFrameNodeContainer'
import { ActivityNodeContainer } from './ActivityNodeContainer'
import { EDGE_STYLES } from '../lib/edgeTheme'
import {
  computeAlignmentUpdates,
  computeDistributeUpdates,
  computeFrameLayout,
  computeGridUpdates,
  type AlignMode,
  type DistributeAxis,
} from '../lib/flowLayout'
import {
  buildClipboardPayload,
  getClipboardBounds,
  readClipboardData,
  writeClipboardData,
  type FlowClipboardData,
} from '../lib/flowClipboard'
import {
  nodeAbsoluteBox,
  resolveEdgeHandles,
  sourceHandleOf,
  targetHandleOf,
  type AlignBox,
  type ConnectHandle,
} from '../lib/edgeAnchors'
import { resolveFrameDrop } from '../lib/flowParent'
import {
  readFlowViewport,
  readMinimapOpen,
  viewportOverlapsBounds,
  writeFlowViewport,
  writeMinimapOpen,
  type ViewportBounds,
} from '../lib/flowViewport'
import {
  ACTIVITY_SHAPES,
  activityNodeSize,
  defaultActivityShape,
  getEdgeById,
  getFrameById,
  getFrameMap,
  getNodeById,
  getNodeMap,
  isFramePositionValid,
  planFrameResize,
  useActivityStore,
  type ActivityEdge,
  type ActivityEdgeRoute,
  type ActivityEdgeType,
  type ActivityFrame,
  type ActivityNode,
  type ActivityShape,
} from '../store/activityStore'
import { useActivityUiStore } from '../store/activityUiStore'
import type {
  ActivityEdgeData,
  ActivityGraphNode,
  ActivityNodeData,
  FrameNodeData,
} from '../model/flowTypes'
import { FlowInteractionContext } from '../model/flowInteraction'
import { FlowReadOnlyContext } from '../model/flowReadOnly'
import '../activity.css'

const TERM_MIME = DND_MIME.term
const SHAPE_MIME = DND_MIME.shape
const SNAP_THRESHOLD = 6

const nodeTypes = {
  frame: ActivityFrameNodeContainer,
  activity: ActivityNodeContainer,
} as unknown as NodeTypes

const edgeTypes = {
  avoid: AvoidEdge,
} as unknown as EdgeTypes

type ActivityFlowEdge = Edge<ActivityEdgeData> & {
  pathOptions?: { borderRadius: number; offset: number }
}

interface DragSession {
  primaryId: string
  primaryType: 'frame' | 'activity' | 'other'
  frameIds: Set<string>
  nodeIds: Set<string>
  /** Dragged activity nodes whose parent frame is also being dragged. */
  skipNodeIds: Set<string>
  frameTargets: AlignBox[]
  frameValidationFrames: ActivityFrame[]
  nodeTargets: AlignBox[]
  parentFrame: ActivityFrame | null
  domElement: HTMLElement | null
  lastSnapX: number
  lastSnapY: number
}

export interface ActivityCanvasHandle {
  fitAll: () => void
}

export interface ActivityCanvasContainerProps {
  readOnly?: boolean
  /** When set, the canvas remembers its viewport per Flow in localStorage. */
  viewportKey?: string
}

const ROUTE_FLOW_TYPES: Record<ActivityEdgeRoute, string> = {
  rounded: 'smoothstep',
  orthogonal: 'step',
  bezier: 'default',
  straight: 'straight',
  avoid: 'avoid',
}

const edgeVisualCache = new Map<
  ActivityEdgeType,
  {
    defaultStyle: CSSProperties
    selectedStyle: CSSProperties
    markerEnd: ActivityFlowEdge['markerEnd']
  }
>()

const EDGE_LABEL_STYLE: CSSProperties = { fill: 'var(--text-muted)', fontSize: 10 }
const EDGE_LABEL_BG_STYLE: CSSProperties = {
  fill: 'var(--bg-elevated)',
  fillOpacity: 0.92,
}

function edgeVisual(type: ActivityEdgeType) {
  let cached = edgeVisualCache.get(type)
  if (!cached) {
    const style = EDGE_STYLES[type]
    cached = {
      defaultStyle: {
        stroke: style.color,
        strokeWidth: 1.6,
        strokeDasharray: style.dash,
        ['--edge-color' as string]: style.color,
      } as CSSProperties,
      selectedStyle: {
        stroke: style.color,
        strokeWidth: 2.1,
        strokeDasharray: style.dash,
        ['--edge-color' as string]: style.color,
      } as CSSProperties,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: style.color,
        width: 16,
        height: 16,
      },
    }
    edgeVisualCache.set(type, cached)
  }
  return cached
}

function toFlowEdge(
  edge: ActivityEdge,
  selected = false,
  handles: { sourceHandle: ConnectHandle; targetHandle: ConnectHandle } = {
    sourceHandle: sourceHandleOf(edge.sourceHandle),
    targetHandle: targetHandleOf(edge.targetHandle),
  },
): ActivityFlowEdge {
  const route = edge.route ?? 'rounded'
  const visual = edgeVisual(edge.type)
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: handles.sourceHandle,
    targetHandle: handles.targetHandle,
    type: ROUTE_FLOW_TYPES[route] ?? 'smoothstep',
    pathOptions: route === 'rounded' ? { borderRadius: 8, offset: 20 } : undefined,
    label: edge.label,
    selected,
    data: { edgeType: edge.type },
    labelStyle: EDGE_LABEL_STYLE,
    labelBgStyle: EDGE_LABEL_BG_STYLE,
    style: selected ? visual.selectedStyle : visual.defaultStyle,
    markerEnd: visual.markerEnd,
    interactionWidth: 28,
  }
}

function applyEdgeSelectionStyle(edge: ActivityFlowEdge): ActivityFlowEdge {
  const visual = edgeVisual(edge.data?.edgeType ?? 'flow')
  const nextStyle = edge.selected ? visual.selectedStyle : visual.defaultStyle
  if (edge.style === nextStyle) return edge
  return { ...edge, style: nextStyle }
}

function resolveHandlesForEdge(
  edge: ActivityEdge,
  nodeMap: Map<string, ActivityNode>,
  frameMap: Map<string, ActivityFrame>,
): { sourceHandle: ConnectHandle; targetHandle: ConnectHandle } {
  const sourceNode = nodeMap.get(edge.source)
  const targetNode = nodeMap.get(edge.target)
  const sourceBox = sourceNode
    ? nodeAbsoluteBox(
        sourceNode,
        sourceNode.parentId ? frameMap.get(sourceNode.parentId) : undefined,
      )
    : undefined
  const targetBox = targetNode
    ? nodeAbsoluteBox(
        targetNode,
        targetNode.parentId ? frameMap.get(targetNode.parentId) : undefined,
      )
    : undefined
  return resolveEdgeHandles(edge, sourceBox, targetBox)
}

function buildFlowNodes(
  frames: ActivityFrame[],
  nodes: ActivityNode[],
  previous: ActivityGraphNode[] = [],
  readOnly = false,
): ActivityGraphNode[] {
  const previousById = new Map(previous.map((node) => [node.id, node]))
  const frameNodes = frames.map((frame): ActivityGraphNode => {
    const old = previousById.get(frame.id)
    if (
      old &&
      old.type === 'frame' &&
      old.data === (frame as FrameNodeData) &&
      old.position.x === frame.x &&
      old.position.y === frame.y &&
      old.width === frame.width &&
      old.height === frame.height &&
      old.draggable === !readOnly &&
      old.deletable === !readOnly
    ) {
      return old
    }
    return {
      id: frame.id,
      type: 'frame',
      position: { x: frame.x, y: frame.y },
      data: frame as FrameNodeData,
      draggable: !readOnly,
      selectable: true,
      deletable: !readOnly,
      zIndex: -1,
      width: frame.width,
      height: frame.height,
      style: { pointerEvents: 'none' },
      selected: old?.selected ?? false,
      measured: old?.measured,
    }
  })
  const activityNodes = nodes.map((node): ActivityGraphNode => {
    const old = previousById.get(node.id)
    const size = activityNodeSize(node)
    if (
      old &&
      old.type === 'activity' &&
      old.data === (node as ActivityNodeData) &&
      old.position.x === node.x &&
      old.position.y === node.y &&
      old.parentId === node.parentId &&
      old.extent === undefined &&
      old.width === size.width &&
      old.height === size.height &&
      old.draggable === !readOnly &&
      old.deletable === !readOnly
    ) {
      return old
    }
    return {
      id: node.id,
      type: 'activity',
      position: { x: node.x, y: node.y },
      data: node as ActivityNodeData,
      parentId: node.parentId,
      draggable: !readOnly,
      selectable: true,
      deletable: !readOnly,
      zIndex: 2,
      width: size.width,
      height: size.height,
      selected: old?.selected ?? false,
      measured: old?.measured,
    }
  })
  return [...frameNodes, ...activityNodes]
}

function computeContentBounds(
  frames: ActivityFrame[],
  nodes: ActivityNode[],
): ViewportBounds | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const frame of frames) {
    minX = Math.min(minX, frame.x)
    minY = Math.min(minY, frame.y)
    maxX = Math.max(maxX, frame.x + frame.width)
    maxY = Math.max(maxY, frame.y + frame.height)
  }
  const frameMap = getFrameMap({ frames })
  for (const node of nodes) {
    const box = nodeAbsoluteBox(
      node,
      node.parentId ? frameMap.get(node.parentId) : undefined,
    )
    minX = Math.min(minX, box.x)
    minY = Math.min(minY, box.y)
    maxX = Math.max(maxX, box.x + box.w)
    maxY = Math.max(maxY, box.y + box.h)
  }
  if (!Number.isFinite(minX)) return null
  return { minX, minY, maxX, maxY }
}

interface ActivityCanvasInnerProps extends ActivityCanvasContainerProps {
  handleRef: ForwardedRef<ActivityCanvasHandle>
}

function ActivityCanvasInner({
  readOnly = false,
  viewportKey,
  handleRef,
}: ActivityCanvasInnerProps) {
  const frames = useActivityStore((state) => state.frames)
  const storeNodes = useActivityStore((state) => state.nodes)
  const storeEdges = useActivityStore((state) => state.edges)
  const addEdge = useActivityStore((state) => state.addEdge)
  const setEdgeLabel = useActivityStore((state) => state.setEdgeLabel)
  const setEdgeType = useActivityStore((state) => state.setEdgeType)
  const setEdgeRoute = useActivityStore((state) => state.setEdgeRoute)

  const {
    fitView,
    screenToFlowPosition,
    getViewport,
    zoomIn,
    zoomOut,
    zoomTo,
    setViewport,
  } = useReactFlow<ActivityGraphNode>()
  const nodesInitialized = useNodesInitialized()

  const canvasRef = useRef<HTMLDivElement>(null)
  const [nodes, setNodes] = useState<ActivityGraphNode[]>(() =>
    buildFlowNodes(frames, storeNodes, [], readOnly),
  )
  const [flowEdges, setFlowEdges] = useState<ActivityFlowEdge[]>(() => {
    const nodeMap = getNodeMap({ nodes: storeNodes })
    const frameMap = getFrameMap({ frames })
    return storeEdges.map((edge) =>
      toFlowEdge(edge, false, resolveHandlesForEdge(edge, nodeMap, frameMap)),
    )
  })
  const nodesRef = useRef(nodes)
  const flowEdgesRef = useRef(flowEdges)
  nodesRef.current = nodes
  flowEdgesRef.current = flowEdges

  const draggingNodeIdRef = useRef<string | null>(null)
  const dragSessionRef = useRef<DragSession | null>(null)
  const snapDiffRef = useRef({ x: 0, y: 0 })
  const dragRafRef = useRef<number | null>(null)
  const latestDragNodeRef = useRef<ActivityGraphNode | null>(null)
  const selectionStartRef = useRef<{ x: number; y: number } | null>(null)
  const autoFitDoneRef = useRef(false)
  const gestureCountRef = useRef(0)
  const pendingKeyboardMovesRef = useRef(new Map<string, { x: number; y: number }>())
  const keyboardMoveTimerRef = useRef<number | undefined>(undefined)
  const pendingRemovalRef = useRef({
    nodeIds: new Set<string>(),
    edgeIds: new Set<string>(),
    scheduled: false,
  })
  const [guideLinesX, setGuideLinesX] = useState<number[]>([])
  const [guideLinesY, setGuideLinesY] = useState<number[]>([])
  const [connecting, setConnecting] = useState(false)
  const [connectTargetId, setConnectTargetId] = useState<string | null>(null)
  const [dragTargetFrameId, setDragTargetFrameId] = useState<string | null>(null)
  const [dropPreview, setDropPreview] = useState<{
    clientX: number
    clientY: number
    flowX: number
    flowY: number
    kind: 'shape' | 'term'
    shape?: ActivityShape
    frameId?: string
  } | null>(null)
  const clipboardRef = useRef<FlowClipboardData | null>(null)
  const pendingSelectionRef = useRef<Set<string> | null>(null)
  const lastPointerClientRef = useRef<{ x: number; y: number } | null>(null)
  const lastDraggedShapeRef = useRef<ActivityShape>('rect')
  const farLodRef = useRef(false)
  const selectedNodeIds = useActivityUiStore((state) => state.selectedNodeIds)

  const [edgeMenu, setEdgeMenu] = useState<{ edgeId: string; x: number; y: number } | null>(
    null,
  )
  const [nodeMenu, setNodeMenu] = useState<{ nodeId: string; x: number; y: number } | null>(
    null,
  )
  const [edgeLabelDraft, setEdgeLabelDraft] = useState('')
  const [edgeLabelFocus, setEdgeLabelFocus] = useState(false)
  const [selectionMode, setSelectionMode] = useState(false)
  const [frameDrawMode, setFrameDrawMode] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [minimapOpen, setMinimapOpen] = useState(readMinimapOpen)
  const [drawRect, setDrawRect] = useState<{
    x: number
    y: number
    width: number
    height: number
  } | null>(null)

  const setInteractingAttribute = useCallback((active: boolean) => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (active) canvas.dataset.interacting = 'true'
    else delete canvas.dataset.interacting
  }, [])

  const setZoomVars = useCallback((zoom: number, x = 0, y = 0) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const safeZoom = zoom > 0 ? zoom : 1
    canvas.style.setProperty('--flow-zoom', String(safeZoom))
    canvas.style.setProperty('--flow-zoom-inv', String(1 / safeZoom))
    canvas.style.setProperty(
      '--grid-size',
      `${Math.max(10, Math.min(40, 22 * safeZoom))}px`,
    )
    canvas.style.setProperty('--grid-x', `${x}px`)
    canvas.style.setProperty('--grid-y', `${y}px`)
    const far = farLodRef.current ? safeZoom <= 0.62 : safeZoom <= 0.55
    if (far !== farLodRef.current) {
      farLodRef.current = far
      if (far) canvas.dataset.lod = 'far'
      else delete canvas.dataset.lod
    }
  }, [])

  useEffect(() => {
    const viewport = getViewport()
    setZoomVars(viewport.zoom, viewport.x, viewport.y)
  }, [setZoomVars, getViewport])

  useEffect(() => {
    useActivityStore.getState().setReadOnly(readOnly)
  }, [readOnly])

  const beginGesture = useCallback(() => {
    gestureCountRef.current += 1
    if (gestureCountRef.current === 1) setInteractingAttribute(true)
  }, [setInteractingAttribute])

  const endGesture = useCallback(() => {
    gestureCountRef.current = Math.max(0, gestureCountRef.current - 1)
    if (gestureCountRef.current === 0) setInteractingAttribute(false)
  }, [setInteractingAttribute])

  const flushPendingRemovals = useCallback(() => {
    const pending = pendingRemovalRef.current
    pending.scheduled = false
    if (!pending.nodeIds.size && !pending.edgeIds.size) return
    const nodeIds = [...pending.nodeIds]
    const edgeIds = [...pending.edgeIds]
    pending.nodeIds.clear()
    pending.edgeIds.clear()
    useActivityStore.getState().removeEntities({ nodeIds, edgeIds })
  }, [])

  const queueRemoval = useCallback(
    (kind: 'node' | 'edge', ids: string[]) => {
      if (!ids.length) return
      const pending = pendingRemovalRef.current
      for (const id of ids) {
        if (kind === 'node') pending.nodeIds.add(id)
        else pending.edgeIds.add(id)
      }
      if (pending.scheduled) return
      pending.scheduled = true
      queueMicrotask(flushPendingRemovals)
    },
    [flushPendingRemovals],
  )

  const commitGraphPositions = useCallback(
    (
      entries: Map<string, { x: number; y: number; parentId?: string | null }>,
      snap?: { x: number; y: number },
    ) => {
      if (!entries.size) return
      const store = useActivityStore.getState()
      const frameMap = getFrameMap(store)
      const draggedFrameIds = new Set<string>()
      for (const id of entries.keys()) {
        if (frameMap.has(id)) draggedFrameIds.add(id)
      }
      const nextFrames: Array<{ id: string; x: number; y: number }> = []
      const nextNodes: Array<{
        id: string
        x: number
        y: number
        parentId?: string | null
      }> = []
      const snapX = snap?.x ?? 0
      const snapY = snap?.y ?? 0
      for (const [id, position] of entries) {
        const x = position.x + snapX
        const y = position.y + snapY
        if (frameMap.has(id)) {
          nextFrames.push({ id, x, y })
          continue
        }
        const node = getNodeById(store, id)
        if (!node) continue
        if (node.parentId && draggedFrameIds.has(node.parentId)) continue
        nextNodes.push({ id, x, y, parentId: position.parentId })
      }
      if (!nextFrames.length && !nextNodes.length) return
      store.moveEntities({ frames: nextFrames, nodes: nextNodes })
    },
    [],
  )

  const flushKeyboardMoves = useCallback(() => {
    window.clearTimeout(keyboardMoveTimerRef.current)
    keyboardMoveTimerRef.current = undefined
    const pending = pendingKeyboardMovesRef.current
    if (!pending.size) return
    const entries = new Map(pending)
    pending.clear()
    commitGraphPositions(entries)
  }, [commitGraphPositions])

  const previewFrameResize = useCallback((frameId: string, rect: { x: number; y: number; width: number; height: number }) => {
    const store = useActivityStore.getState()
    const plan = planFrameResize(store.frames, store.nodes, frameId, rect)
    if (!plan) return
    const plannedFrames = new Map(plan.frames.map((frame) => [frame.id, frame]))
    setNodes((previous) => {
      let changed = false
      const next = previous.map((node) => {
        if (node.type !== 'frame' || node.id === frameId) return node
        const planned = plannedFrames.get(node.id)
        if (!planned) return node
        if (node.position.x === planned.x && node.position.y === planned.y) return node
        changed = true
        return { ...node, position: { x: planned.x, y: planned.y } }
      })
      return changed ? next : previous
    })
  }, [])

  const setResizeGuides = useCallback(
    (flowLinesX: number[], flowLinesY: number[]) => {
      const viewport = getViewport()
      const nextX = flowLinesX.map((line) => viewport.x + line * viewport.zoom)
      const nextY = flowLinesY.map((line) => viewport.y + line * viewport.zoom)
      setGuideLinesX((previous) =>
        previous.length === nextX.length &&
        previous.every((line, index) => Math.abs(line - nextX[index]) < 0.5)
          ? previous
          : nextX,
      )
      setGuideLinesY((previous) =>
        previous.length === nextY.length &&
        previous.every((line, index) => Math.abs(line - nextY[index]) < 0.5)
          ? previous
          : nextY,
      )
    },
    [getViewport],
  )

  const interaction = useMemo(
    () => ({ beginGesture, endGesture, previewFrameResize, setResizeGuides }),
    [beginGesture, endGesture, previewFrameResize, setResizeGuides],
  )

  useEffect(() => {
    return () => {
      window.clearTimeout(keyboardMoveTimerRef.current)
      if (dragRafRef.current !== null) cancelAnimationFrame(dragRafRef.current)
      setInteractingAttribute(false)
    }
  }, [setInteractingAttribute])

  // Store is the canonical model; mirror it into React Flow's controlled state
  // while preserving selection and measured dimensions owned by the canvas.
  useEffect(() => {
    setNodes((previous) => buildFlowNodes(frames, storeNodes, previous, readOnly))
  }, [frames, storeNodes, readOnly])

  useEffect(() => {
    const nodeMap = getNodeMap({ nodes: storeNodes })
    const frameMap = getFrameMap({ frames })
    setFlowEdges((previous) => {
      const previousById = new Map(previous.map((edge) => [edge.id, edge]))
      return storeEdges.map((edge) => {
        const old = previousById.get(edge.id)
        const selected = old?.selected ?? false
        const handles = resolveHandlesForEdge(edge, nodeMap, frameMap)
        const route = edge.route ?? 'rounded'
        const type = ROUTE_FLOW_TYPES[route] ?? 'smoothstep'
        if (
          old &&
          old.source === edge.source &&
          old.target === edge.target &&
          old.sourceHandle === handles.sourceHandle &&
          old.targetHandle === handles.targetHandle &&
          old.type === type &&
          old.label === edge.label &&
          old.selected === selected &&
          old.data?.edgeType === edge.type &&
          (old.pathOptions?.borderRadius ?? undefined) ===
            (route === 'rounded' ? 8 : undefined) &&
          (old.pathOptions?.offset ?? undefined) ===
            (route === 'rounded' ? 20 : undefined)
        ) {
          return old
        }
        return toFlowEdge(edge, selected, handles)
      })
    })
  }, [storeEdges, storeNodes, frames])

  useEffect(() => {
    useActivityUiStore
      .getState()
      .setSelection(
        nodesRef.current.filter((node) => node.selected).map((node) => node.id),
        flowEdgesRef.current.filter((edge) => edge.selected).map((edge) => edge.id),
      )
  }, [nodes, flowEdges])

  useEffect(() => {
    autoFitDoneRef.current = false
  }, [viewportKey])

  useEffect(() => {
    if (!nodesInitialized || autoFitDoneRef.current) return
    autoFitDoneRef.current = true
    const saved = viewportKey ? readFlowViewport(viewportKey) : null
    const canvas = canvasRef.current
    const store = useActivityStore.getState()
    const bounds = computeContentBounds(store.frames, store.nodes)
    const canRestore = Boolean(
      saved &&
        bounds &&
        canvas &&
        viewportOverlapsBounds(
          saved,
          { width: canvas.clientWidth, height: canvas.clientHeight },
          bounds,
        ),
    )
    const applyViewport = () => {
      const viewport = getViewport()
      setZoomVars(viewport.zoom, viewport.x, viewport.y)
    }
    if (saved && canRestore) {
      void setViewport(saved, { duration: 0 }).then(applyViewport)
    } else {
      void fitView({ padding: 0.14, duration: 0, minZoom: 0.35, maxZoom: 1.6 }).then(
        applyViewport,
      )
    }
  }, [
    nodesInitialized,
    viewportKey,
    fitView,
    getViewport,
    setViewport,
    setZoomVars,
  ])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (!connecting) {
      delete canvas.dataset.connecting
      setConnectTargetId(null)
      return
    }
    canvas.dataset.connecting = 'true'
    let raf = 0
    let lastEvent: PointerEvent | null = null
    const update = () => {
      raf = 0
      if (!lastEvent) return
      const point = screenToFlowPosition({
        x: lastEvent.clientX,
        y: lastEvent.clientY,
      })
      const store = useActivityStore.getState()
      const frameMap = getFrameMap(store)
      const threshold = 24 / (getViewport().zoom || 1)
      let best: { id: string; area: number } | null = null
      for (const node of store.nodes) {
        const box = nodeAbsoluteBox(
          node,
          node.parentId ? frameMap.get(node.parentId) : undefined,
        )
        const dx =
          point.x < box.x
            ? box.x - point.x
            : point.x > box.x + box.w
              ? point.x - (box.x + box.w)
              : 0
        const dy =
          point.y < box.y
            ? box.y - point.y
            : point.y > box.y + box.h
              ? point.y - (box.y + box.h)
              : 0
        if (dx <= threshold && dy <= threshold) {
          const area = box.w * box.h
          if (!best || area < best.area) best = { id: node.id, area }
        }
      }
      const nextId = best?.id ?? null
      setConnectTargetId((previousId) =>
        previousId === nextId ? previousId : nextId,
      )
    }
    const onPointerMove = (event: PointerEvent) => {
      lastEvent = event
      if (!raf) raf = requestAnimationFrame(update)
    }
    window.addEventListener('pointermove', onPointerMove, true)
    return () => {
      if (raf) cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onPointerMove, true)
      delete canvas.dataset.connecting
    }
  }, [connecting, screenToFlowPosition, getViewport])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !connectTargetId) return
    const element = canvas.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${connectTargetId}"]`,
    )
    element?.classList.add('connect-target')
    return () => element?.classList.remove('connect-target')
  }, [connectTargetId])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !dragTargetFrameId) return
    const element = canvas.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${dragTargetFrameId}"]`,
    )
    element?.classList.add('drop-target')
    return () => element?.classList.remove('drop-target')
  }, [dragTargetFrameId])

  useEffect(() => {
    const canvas = canvasRef.current
    const frameId = dropPreview?.frameId
    if (!canvas || !frameId) return
    const element = canvas.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${frameId}"]`,
    )
    element?.classList.add('drop-target')
    return () => element?.classList.remove('drop-target')
  }, [dropPreview?.frameId])

  useEffect(() => {
    const pending = pendingSelectionRef.current
    if (!pending || !pending.size) return
    const existing = new Set(nodesRef.current.map((node) => node.id))
    if (![...pending].some((id) => existing.has(id))) return
    pendingSelectionRef.current = null
    setNodes((previous) =>
      previous.map((node) => ({ ...node, selected: pending.has(node.id) })),
    )
    setFlowEdges((previous) => {
      let changed = false
      const next = previous.map((edge) => {
        if (!edge.selected) return edge
        changed = true
        return applyEdgeSelectionStyle({ ...edge, selected: false })
      })
      return changed ? next : previous
    })
    useActivityUiStore.getState().setSelection(pending, [])
  }, [nodes, flowEdges])

  useEffect(() => {
    if (!nodeMenu) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest('.node-popover')) return
      setNodeMenu(null)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [nodeMenu])

  useEffect(() => {
    if (!edgeMenu) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest('.edge-popover')) return
      setEdgeMenu(null)
      setEdgeLabelFocus(false)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [edgeMenu])

  const menuEdge = edgeMenu
    ? getEdgeById({ edges: storeEdges }, edgeMenu.edgeId)
    : undefined
  const menuNode = nodeMenu
    ? getNodeById({ nodes: storeNodes }, nodeMenu.nodeId)
    : undefined

  const handleNodesChange: OnNodesChange<ActivityGraphNode> = (changes) => {
    if (readOnly) {
      const safe = changes.filter(
        (change) => change.type !== 'remove' && change.type !== 'position',
      )
      if (safe.length) setNodes((previous) => applyNodeChanges(safe, previous))
      return
    }
    const removed: string[] = []
    const positionUpdates: Array<{ id: string; x: number; y: number }> = []
    const session = dragSessionRef.current
    const store = useActivityStore.getState()
    const frameMap = session ? getFrameMap(store) : null
    const adjustedChanges = changes.map((change) => {
      if (
        change.type !== 'position' ||
        !change.position ||
        !session ||
        !frameMap ||
        !session.nodeIds.has(change.id) ||
        session.skipNodeIds.has(change.id)
      ) {
        return change
      }
      const stored = getNodeById(store, change.id)
      if (!stored) return change
      const sourceFrame = stored.parentId
        ? frameMap.get(stored.parentId)
        : undefined
      const size = activityNodeSize(stored)
      const rawAbsX = (sourceFrame?.x ?? 0) + change.position.x
      const rawAbsY = (sourceFrame?.y ?? 0) + change.position.y
      const drop = resolveFrameDrop({
        frames: store.frames,
        parentId: stored.parentId,
        absoluteX: rawAbsX,
        absoluteY: rawAbsY,
        width: size.width,
        height: size.height,
      })
      let visualAbsX = drop.x
      let visualAbsY = drop.y
      if (drop.kind !== 'detach') {
        const targetFrame = frameMap.get(drop.frameId)
        if (!targetFrame) return change
        visualAbsX = targetFrame.x + drop.x
        visualAbsY = targetFrame.y + drop.y
      }
      const nextX = visualAbsX - (sourceFrame?.x ?? 0)
      const nextY = visualAbsY - (sourceFrame?.y ?? 0)
      if (nextX === change.position.x && nextY === change.position.y) {
        return change
      }
      return { ...change, position: { x: nextX, y: nextY } }
    })
    for (const change of adjustedChanges) {
      if (change.type === 'remove') removed.push(change.id)
      else if (change.type === 'position' && change.position) {
        positionUpdates.push({
          id: change.id,
          x: change.position.x,
          y: change.position.y,
        })
      }
    }
    setNodes((previous) => applyNodeChanges(adjustedChanges, previous))
    if (removed.length) queueRemoval('node', removed)
    if (positionUpdates.length && gestureCountRef.current === 0) {
      const pending = pendingKeyboardMovesRef.current
      for (const update of positionUpdates) {
        pending.set(update.id, { x: update.x, y: update.y })
      }
      window.clearTimeout(keyboardMoveTimerRef.current)
      keyboardMoveTimerRef.current = window.setTimeout(flushKeyboardMoves, 120)
    }
  }

  const handleEdgesChange: OnEdgesChange<ActivityFlowEdge> = (changes) => {
    if (readOnly) {
      const safe = changes.filter((change) => change.type !== 'remove')
      if (safe.length) {
        setFlowEdges((previous) =>
          applyEdgeChanges(safe, previous).map(applyEdgeSelectionStyle),
        )
      }
      return
    }
    const removed: string[] = []
    for (const change of changes) {
      if (change.type === 'remove') removed.push(change.id)
    }
    setFlowEdges((previous) =>
      applyEdgeChanges(changes, previous).map(applyEdgeSelectionStyle),
    )
    if (removed.length) queueRemoval('edge', removed)
  }

  const handleBeforeDelete: OnBeforeDelete<ActivityGraphNode, ActivityFlowEdge> =
    useCallback(
      async ({ nodes: nodesToDelete, edges: edgesToDelete }) => {
        if (readOnly) return false
        const store = useActivityStore.getState()
        const frameIds = new Set(
          nodesToDelete
            .filter((node) => store.frames.some((frame) => frame.id === node.id))
            .map((node) => node.id),
        )
        if (!frameIds.size) return { nodes: nodesToDelete, edges: edgesToDelete }
        const protectedNodeIds = new Set(
          store.nodes
            .filter((node) => node.parentId && frameIds.has(node.parentId))
            .map((node) => node.id),
        )
        if (!protectedNodeIds.size) {
          return { nodes: nodesToDelete, edges: edgesToDelete }
        }
        const allowedNodes = nodesToDelete.filter(
          (node) => !protectedNodeIds.has(node.id),
        )
        const deletedNodeIds = new Set(allowedNodes.map((node) => node.id))
        const allowedEdges = edgesToDelete.filter((edge) => {
          if (deletedNodeIds.has(edge.source) || deletedNodeIds.has(edge.target)) {
            return true
          }
          if (
            protectedNodeIds.has(edge.source) ||
            protectedNodeIds.has(edge.target)
          ) {
            return false
          }
          return true
        })
        return { nodes: allowedNodes, edges: allowedEdges }
      },
      [readOnly],
    )

  function onConnect(connection: Connection) {
    if (readOnly) return
    if (!connection.source || !connection.target) return
    if (connection.source === connection.target) return
    const handle = connection.sourceHandle ?? undefined
    const sourceNode = getNodeById(useActivityStore.getState(), connection.source)
    let type: ActivityEdgeType =
      handle === 'yes' ? 'yes' : handle === 'no' ? 'no' : 'flow'
    if (sourceNode?.kind === 'decision') {
      if (handle === 'connect-bottom' || handle === 'yes') type = 'yes'
      else if (handle === 'connect-right' || handle === 'no') type = 'no'
    }
    addEdge(
      connection.source,
      connection.target,
      type,
      handle,
      connection.targetHandle ?? undefined,
    )
  }

  function closeEdgeMenu() {
    setEdgeMenu(null)
    setEdgeLabelFocus(false)
  }

  function openEdgeMenu(
    edge: Edge,
    clientX: number,
    clientY: number,
    focusLabel = false,
  ) {
    if (readOnly) return
    setNodeMenu(null)
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = 190
    const height = 430
    setEdgeMenu({
      edgeId: edge.id,
      x: Math.max(8, Math.min(clientX - rect.left, rect.width - width - 8)),
      y: Math.max(8, Math.min(clientY - rect.top, rect.height - height - 8)),
    })
    setEdgeLabelDraft(
      getEdgeById(useActivityStore.getState(), edge.id)?.label ?? '',
    )
    setEdgeLabelFocus(focusLabel)
  }

  function insertNodeOnMenuEdge() {
    if (!edgeMenu) return
    const newNodeId = useActivityStore.getState().splitEdgeWithNode(edgeMenu.edgeId)
    closeEdgeMenu()
    if (newNodeId) {
      pendingSelectionRef.current = new Set([newNodeId])
    }
  }

  const handleNodeClick: NodeMouseHandler<ActivityGraphNode> = (event, node) => {
    closeEdgeMenu()
    if (readOnly || node.type !== 'activity') {
      setNodeMenu(null)
      return
    }
    const canvas = canvasRef.current
    const rect = canvas?.getBoundingClientRect()
    if (!canvas || !rect) return
    const element = canvas.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${node.id}"] .activity-node`,
    )
    const nodeRect = element?.getBoundingClientRect()
    if (!nodeRect) {
      setNodeMenu(null)
      return
    }
    const width = 178
    const height = 230
    let x = nodeRect.right - rect.left + 10
    if (x + width > rect.width - 8) {
      x = nodeRect.left - rect.left - width - 10
    }
    x = Math.max(8, Math.min(x, Math.max(8, rect.width - width - 8)))
    const y = Math.max(
      8,
      Math.min(nodeRect.top - rect.top, Math.max(8, rect.height - height - 8)),
    )
    setNodeMenu({ nodeId: node.id, x, y })
  }

  function onEdgeClick(event: ReactMouseEvent, edge: Edge) {
    openEdgeMenu(edge, event.clientX, event.clientY, false)
  }

  function onEdgeDoubleClick(event: ReactMouseEvent, edge: Edge) {
    openEdgeMenu(edge, event.clientX, event.clientY, true)
  }

  function saveEdgeLabel() {
    if (!edgeMenu) return
    setEdgeLabel(edgeMenu.edgeId, edgeLabelDraft)
    closeEdgeMenu()
  }

  function applyEdgeType(type: ActivityEdgeType) {
    if (!edgeMenu) return
    setEdgeType(edgeMenu.edgeId, type)
  }

  function applyEdgeRoute(route: ActivityEdgeRoute) {
    if (!edgeMenu) return
    setEdgeRoute(edgeMenu.edgeId, route)
  }

  function addShapeAt(
    shape: ActivityShape,
    label: string,
    point: { x: number; y: number },
    termRef?: ActivityNode['termRef'],
  ) {
    if (readOnly) return
    const kind = shape === 'diamond' ? 'decision' : 'action'
    const size = activityNodeSize({ kind, shape })
    const store = useActivityStore.getState()
    const absoluteX = point.x - size.width / 2
    const absoluteY = point.y - size.height / 2
    const drop = resolveFrameDrop({
      frames: store.frames,
      absoluteX,
      absoluteY,
      width: size.width,
      height: size.height,
    })
    if (drop.kind !== 'detach') {
      store.addNode(kind, label, drop.frameId, drop.x, drop.y, shape, termRef)
      return
    }
    store.addNode(kind, label, undefined, absoluteX, absoluteY, shape, termRef)
  }

  function onShapeDragStart(event: DragEvent<HTMLButtonElement>, shape: ActivityShape) {
    if (!event.dataTransfer) return
    lastDraggedShapeRef.current = shape
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(SHAPE_MIME, shape)
    event.dataTransfer.setData('text/plain', shape)
  }

  function dragType(event: DragEvent<HTMLDivElement>): 'shape' | 'term' | null {
    const types = event.dataTransfer?.types ?? []
    if (types.includes(SHAPE_MIME)) return 'shape'
    if (types.includes(TERM_MIME)) return 'term'
    return null
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (readOnly) return
    const type = dragType(event)
    if (!type) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const flow = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    const previewShape = type === 'shape' ? lastDraggedShapeRef.current : 'rect'
    const previewKind = previewShape === 'diamond' ? 'decision' : 'action'
    const previewSize = activityNodeSize({ kind: previewKind, shape: previewShape })
    const drop = resolveFrameDrop({
      frames: useActivityStore.getState().frames,
      absoluteX: flow.x - previewSize.width / 2,
      absoluteY: flow.y - previewSize.height / 2,
      width: previewSize.width,
      height: previewSize.height,
    })
    const next = {
      clientX: Math.round(event.clientX - rect.left),
      clientY: Math.round(event.clientY - rect.top),
      flowX: flow.x,
      flowY: flow.y,
      kind: type,
      shape: type === 'shape' ? lastDraggedShapeRef.current : undefined,
      frameId: drop.kind === 'detach' ? undefined : drop.frameId,
    }
    setDropPreview((previous) =>
      previous &&
      previous.clientX === next.clientX &&
      previous.clientY === next.clientY &&
      previous.kind === next.kind &&
      previous.shape === next.shape &&
      previous.frameId === next.frameId
        ? previous
        : next,
    )
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    const related = event.relatedTarget as Node | null
    if (related && event.currentTarget.contains(related)) return
    setDropPreview(null)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (readOnly) return
    const type = dragType(event)
    if (!type) return
    event.preventDefault()
    setDropPreview(null)
    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY })

    if (type === 'shape') {
      const raw = event.dataTransfer?.getData(SHAPE_MIME) ?? ''
      const shape = ACTIVITY_SHAPES.some((item) => item.value === raw)
        ? (raw as ActivityShape)
        : 'rect'
      addShapeAt(shape, '新节点', point)
      return
    }

    const rawTerm = event.dataTransfer?.getData(TERM_MIME) ?? ''
    let termRef: ActivityNode['termRef']
    let termLabel = event.dataTransfer?.getData('text/plain')?.trim() ?? ''
    try {
      const parsed = JSON.parse(rawTerm) as {
        sourcePath?: unknown
        term?: unknown
        type?: unknown
      }
      if (typeof parsed.sourcePath === 'string' && typeof parsed.term === 'string') {
        termRef = {
          sourcePath: parsed.sourcePath,
          term: parsed.term,
          type: typeof parsed.type === 'string' ? parsed.type : undefined,
        }
        termLabel = parsed.term
      }
    } catch {
      // Older term payloads may not be JSON; fall back to plain label below.
    }
    if (!termLabel) return
    addShapeAt('rect', termLabel, point, termRef)
  }

  function setSnapOffset(nodeId: string, dx: number, dy: number) {
    const session = dragSessionRef.current
    let element: HTMLElement | null | undefined
    if (session && session.primaryId === nodeId) {
      if (session.lastSnapX === dx && session.lastSnapY === dy) return
      session.lastSnapX = dx
      session.lastSnapY = dy
      element = session.domElement
    } else {
      element = canvasRef.current?.querySelector<HTMLElement>(
        `.react-flow__node[data-id="${nodeId}"] .activity-node, .react-flow__node[data-id="${nodeId}"] .frame-node`,
      )
    }
    if (!element) return
    element.style.setProperty('--snap-dx', `${dx}px`)
    element.style.setProperty('--snap-dy', `${dy}px`)
  }

  function applyAlignmentSnap(
    nodeId: string,
    box: AlignBox,
    targets: AlignBox[],
    isValid?: (dx: number, dy: number) => boolean,
  ) {
    const viewport = getViewport()
    const threshold = SNAP_THRESHOLD / (viewport.zoom || 1)
    let bestX: { diff: number; line: number } | null = null
    let bestY: { diff: number; line: number } | null = null
    const linesX = new Set<number>()
    const linesY = new Set<number>()
    const sourceX = [box.x, box.x + box.w / 2, box.x + box.w]
    const sourceY = [box.y, box.y + box.h / 2, box.y + box.h]

    for (const other of targets) {
      const targetX = [other.x, other.x + other.w / 2, other.x + other.w]
      const targetY = [other.y, other.y + other.h / 2, other.y + other.h]
      for (const source of sourceX) {
        for (const line of targetX) {
          const diff = line - source
          if (Math.abs(diff) > threshold) continue
          linesX.add(line)
          if (!bestX || Math.abs(diff) < Math.abs(bestX.diff)) bestX = { diff, line }
        }
      }
      for (const source of sourceY) {
        for (const line of targetY) {
          const diff = line - source
          if (Math.abs(diff) > threshold) continue
          linesY.add(line)
          if (!bestY || Math.abs(diff) < Math.abs(bestY.diff)) bestY = { diff, line }
        }
      }
    }

    const candidates = [
      {
        dx: bestX?.diff ?? 0,
        dy: bestY?.diff ?? 0,
        useX: Boolean(bestX),
        useY: Boolean(bestY),
      },
      ...(bestX ? [{ dx: bestX.diff, dy: 0, useX: true, useY: false }] : []),
      ...(bestY ? [{ dx: 0, dy: bestY.diff, useX: false, useY: true }] : []),
    ]
    const chosen =
      candidates.find((candidate) => !isValid || isValid(candidate.dx, candidate.dy)) ?? {
        dx: 0,
        dy: 0,
        useX: false,
        useY: false,
      }

    snapDiffRef.current = { x: chosen.dx, y: chosen.dy }
    setSnapOffset(nodeId, chosen.dx, chosen.dy)
    const nextGuideX = chosen.useX
      ? [...linesX].map((line) => viewport.x + line * viewport.zoom)
      : []
    const nextGuideY = chosen.useY
      ? [...linesY].map((line) => viewport.y + line * viewport.zoom)
      : []
    setGuideLinesX((previous) =>
      previous.length === nextGuideX.length &&
      previous.every((line, index) => Math.abs(line - nextGuideX[index]) < 0.5)
        ? previous
        : nextGuideX,
    )
    setGuideLinesY((previous) =>
      previous.length === nextGuideY.length &&
      previous.every((line, index) => Math.abs(line - nextGuideY[index]) < 0.5)
        ? previous
        : nextGuideY,
    )
  }

  function resetAlignmentSnap(nodeId: string) {
    snapDiffRef.current = { x: 0, y: 0 }
    setSnapOffset(nodeId, 0, 0)
    setGuideLinesX((previous) => (previous.length ? [] : previous))
    setGuideLinesY((previous) => (previous.length ? [] : previous))
  }

  function computeDragSnap(node: ActivityGraphNode) {
    const session = dragSessionRef.current
    if (!session) return
    const store = useActivityStore.getState()
    if (node.type === 'frame') {
      const frame = getFrameById({ frames: store.frames }, node.id)
      if (!frame) return
      applyAlignmentSnap(
        node.id,
        { x: node.position.x, y: node.position.y, w: frame.width, h: frame.height },
        session.frameTargets,
        (dx, dy) =>
          isFramePositionValid(session.frameValidationFrames, node.id, {
            x: node.position.x + dx,
            y: node.position.y + dy,
            width: frame.width,
            height: frame.height,
          }),
      )
      return
    }
    if (node.type !== 'activity' || draggingNodeIdRef.current !== node.id) return
    const stored = getNodeById(store, node.id)
    if (!stored) return
    const size = activityNodeSize(stored)
    const sourceFrame = stored.parentId
      ? getFrameById(store, stored.parentId)
      : undefined
    const box: AlignBox = {
      x: (sourceFrame?.x ?? 0) + node.position.x,
      y: (sourceFrame?.y ?? 0) + node.position.y,
      w: node.measured?.width ?? node.width ?? size.width,
      h: node.measured?.height ?? node.height ?? size.height,
    }
    const drop = resolveFrameDrop({
      frames: store.frames,
      parentId: stored.parentId,
      absoluteX: box.x,
      absoluteY: box.y,
      width: box.w,
      height: box.h,
    })
    const nextTargetId = drop.kind === 'detach' ? null : drop.frameId
    setDragTargetFrameId((previousId) =>
      previousId === nextTargetId ? previousId : nextTargetId,
    )
    if (
      !session.parentFrame ||
      drop.kind === 'detach' ||
      drop.kind === 'snap-back' ||
      drop.frameId !== session.parentFrame.id
    ) {
      resetAlignmentSnap(node.id)
      return
    }
    applyAlignmentSnap(node.id, box, session.nodeTargets)
  }

  const onNodeDragStart: OnNodeDrag<ActivityGraphNode> = (_event, node, draggedNodes) => {
    if (readOnly) return
    beginGesture()
    setNodeMenu(null)
    setGuideLinesX([])
    setGuideLinesY([])
    setDragTargetFrameId(null)
    snapDiffRef.current = { x: 0, y: 0 }
    latestDragNodeRef.current = null
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current)
      dragRafRef.current = null
    }
    const store = useActivityStore.getState()
    const dragged = draggedNodes?.length ? draggedNodes : [node]
    const frameIds = new Set<string>()
    const nodeIds = new Set<string>()
    for (const item of dragged) {
      if (item.type === 'frame') frameIds.add(item.id)
      else if (item.type === 'activity') nodeIds.add(item.id)
    }
    const skipNodeIds = new Set<string>()
    for (const item of dragged) {
      if (item.type === 'activity' && item.parentId && frameIds.has(item.parentId)) {
        skipNodeIds.add(item.id)
      }
    }
    let frameTargets: AlignBox[] = []
    let frameValidationFrames: ActivityFrame[] = []
    const nodeTargets: AlignBox[] = []
    let parentFrame: ActivityFrame | null = null
    if (node.type === 'frame') {
      frameTargets = store.frames
        .filter((item) => item.id !== node.id && !frameIds.has(item.id))
        .map((item) => ({ x: item.x, y: item.y, w: item.width, h: item.height }))
      frameValidationFrames = store.frames.filter(
        (item) => !frameIds.has(item.id) || item.id === node.id,
      )
    } else if (node.type === 'activity') {
      const stored = getNodeById(store, node.id)
      if (stored?.parentId) {
        const frame = store.frames.find((item) => item.id === stored.parentId) ?? null
        parentFrame = frame
        if (frame) {
          for (const sibling of store.nodes) {
            if (
              sibling.id === node.id ||
              nodeIds.has(sibling.id) ||
              sibling.parentId !== stored.parentId
            ) {
              continue
            }
            const size = activityNodeSize(sibling)
            nodeTargets.push({
              x: frame.x + sibling.x,
              y: frame.y + sibling.y,
              w: size.width,
              h: size.height,
            })
          }
        }
      }
    }
    const primaryElement =
      canvasRef.current?.querySelector<HTMLElement>(
        `.react-flow__node[data-id="${node.id}"] .activity-node, .react-flow__node[data-id="${node.id}"] .frame-node`,
      ) ?? null
    dragSessionRef.current = {
      primaryId: node.id,
      primaryType:
        node.type === 'frame'
          ? 'frame'
          : node.type === 'activity'
            ? 'activity'
            : 'other',
      frameIds,
      nodeIds,
      skipNodeIds,
      frameTargets,
      frameValidationFrames,
      nodeTargets,
      parentFrame,
      domElement: primaryElement,
      lastSnapX: Number.NaN,
      lastSnapY: Number.NaN,
    }

    if (node.type === 'frame') {
      draggingNodeIdRef.current = null
      setSnapOffset(node.id, 0, 0)
      return
    }
    if (node.type !== 'activity') {
      draggingNodeIdRef.current = null
      return
    }
    draggingNodeIdRef.current = node.id
    setSnapOffset(node.id, 0, 0)
  }

  const onNodeDrag: OnNodeDrag<ActivityGraphNode> = (_event, node) => {
    if (readOnly) return
    latestDragNodeRef.current = node
    if (dragRafRef.current !== null) return
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = null
      const latest = latestDragNodeRef.current
      if (latest) computeDragSnap(latest)
    })
  }

  const onNodeDragStop: OnNodeDrag<ActivityGraphNode> = (_event, node, draggedNodes) => {
    if (readOnly) return
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current)
      dragRafRef.current = null
    }
    latestDragNodeRef.current = null
    const session = dragSessionRef.current
    computeDragSnap(node)
    const store = useActivityStore.getState()
    const frameMap = getFrameMap(store)
    const snap = snapDiffRef.current
    const dragged = draggedNodes?.length ? draggedNodes : [node]
    const entries = new Map<
      string,
      { x: number; y: number; parentId?: string | null }
    >()
    for (const item of dragged) {
      if (session?.skipNodeIds.has(item.id)) continue
      if (item.type === 'frame') {
        entries.set(item.id, { x: item.position.x, y: item.position.y })
        continue
      }
      const stored = getNodeById(store, item.id)
      if (!stored) continue
      const sourceFrame = stored.parentId ? frameMap.get(stored.parentId) : undefined
      const absX = (sourceFrame?.x ?? 0) + item.position.x
      const absY = (sourceFrame?.y ?? 0) + item.position.y
      const size = activityNodeSize(stored)
      const drop = resolveFrameDrop({
        frames: store.frames,
        parentId: stored.parentId,
        absoluteX: absX + snap.x,
        absoluteY: absY + snap.y,
        width: size.width,
        height: size.height,
      })
      if (drop.kind === 'detach') {
        entries.set(item.id, {
          x: drop.x - snap.x,
          y: drop.y - snap.y,
          parentId: null,
        })
        continue
      }
      entries.set(item.id, {
        x: drop.x - snap.x,
        y: drop.y - snap.y,
        parentId: drop.frameId,
      })
    }
    if (!entries.size) {
      entries.set(node.id, { x: node.position.x, y: node.position.y })
    }
    const primaryId = session?.primaryId ?? node.id
    setSnapOffset(primaryId, 0, 0)
    if (snap.x !== 0 || snap.y !== 0) {
      setNodes((previous) =>
        previous.map((item) => {
          const entry = entries.get(item.id)
          if (!entry) return item
          return {
            ...item,
            position: { x: entry.x + snap.x, y: entry.y + snap.y },
          }
        }),
      )
    }
    commitGraphPositions(entries, snap)
    draggingNodeIdRef.current = null
    dragSessionRef.current = null
    snapDiffRef.current = { x: 0, y: 0 }
    setGuideLinesX([])
    setGuideLinesY([])
    setDragTargetFrameId(null)
    endGesture()
  }

  const buildSelectionClipboard = useCallback((): FlowClipboardData | null => {
    const store = useActivityStore.getState()
    const selectedIds = new Set(
      nodesRef.current
        .filter((node) => node.selected)
        .map((node) => node.id),
    )
    if (!selectedIds.size) return null
    return buildClipboardPayload(
      store.frames,
      store.nodes,
      store.edges,
      selectedIds,
    )
  }, [])

  const getPasteCenter = useCallback((): { x: number; y: number } => {
    const canvas = canvasRef.current
    const rect = canvas?.getBoundingClientRect()
    if (!canvas || !rect) return { x: 0, y: 0 }
    const pointer = lastPointerClientRef.current
    if (
      pointer &&
      pointer.x >= rect.left &&
      pointer.x <= rect.right &&
      pointer.y >= rect.top &&
      pointer.y <= rect.bottom
    ) {
      return screenToFlowPosition({ x: pointer.x, y: pointer.y })
    }
    return screenToFlowPosition({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    })
  }, [screenToFlowPosition])

  const pasteClipboardData = useCallback(
    (data: FlowClipboardData, center: { x: number; y: number }) => {
      if (readOnly) return
      const result = useActivityStore.getState().pasteClipboard(
        { frames: data.frames, nodes: data.nodes, edges: data.edges },
        center,
      )
      const ids = new Set([...result.frameIds, ...result.nodeIds])
      if (!ids.size) return
      pendingSelectionRef.current = ids
      setNodeMenu(null)
      setEdgeMenu(null)
    },
    [readOnly],
  )

  const copySelection = useCallback(() => {
    if (readOnly) return
    const data = buildSelectionClipboard()
    if (!data) return
    clipboardRef.current = data
    void writeClipboardData(data)
  }, [buildSelectionClipboard, readOnly])

  const cutSelection = useCallback(() => {
    if (readOnly) return
    const data = buildSelectionClipboard()
    if (!data) return
    clipboardRef.current = data
    void writeClipboardData(data)
    const selectedNodeIds = nodesRef.current
      .filter((node) => node.selected)
      .map((node) => node.id)
    const copiedNodeIds = data.nodes.map((node) => node.id)
    const selectedEdgeIds = flowEdgesRef.current
      .filter((edge) => edge.selected)
      .map((edge) => edge.id)
    const nodeIds = [...new Set([...selectedNodeIds, ...copiedNodeIds])]
    useActivityStore.getState().removeEntities({
      nodeIds,
      edgeIds: selectedEdgeIds,
      keepFrameChildren: false,
    })
  }, [buildSelectionClipboard, readOnly])

  const duplicateSelection = useCallback(() => {
    if (readOnly) return
    const data = buildSelectionClipboard()
    if (!data) return
    const bounds = getClipboardBounds(data)
    pasteClipboardData(data, {
      x: bounds.centerX + bounds.width + 24,
      y: bounds.centerY,
    })
  }, [buildSelectionClipboard, pasteClipboardData, readOnly])

  const pasteFromClipboard = useCallback(async () => {
    if (readOnly) return
    let data = clipboardRef.current
    if (!data) {
      data = await readClipboardData()
      if (data) clipboardRef.current = data
    }
    if (!data) return
    pasteClipboardData(data, getPasteCenter())
  }, [getPasteCenter, pasteClipboardData, readOnly])

  const selectedActivityNodes = useMemo(
    () => storeNodes.filter((node) => selectedNodeIds.has(node.id)),
    [storeNodes, selectedNodeIds],
  )

  const applyPositionUpdates = useCallback(
    (updates: Array<{ id: string; x: number; y: number }>) => {
      if (!updates.length) return
      const map = new Map(updates.map((update) => [update.id, update]))
      setNodes((previous) =>
        previous.map((node) => {
          const update = map.get(node.id)
          return update
            ? { ...node, position: { x: update.x, y: update.y } }
            : node
        }),
      )
      useActivityStore.getState().moveEntities({ nodes: updates })
    },
    [],
  )

  const applyAlign = useCallback(
    (mode: AlignMode) => {
      if (readOnly) return
      const store = useActivityStore.getState()
      const selected = store.nodes.filter((node) => selectedNodeIds.has(node.id))
      const updates = computeAlignmentUpdates(selected, getFrameMap(store), mode)
      applyPositionUpdates(updates)
    },
    [applyPositionUpdates, readOnly, selectedNodeIds],
  )

  const applyDistribute = useCallback(
    (axis: DistributeAxis) => {
      if (readOnly) return
      const store = useActivityStore.getState()
      const selected = store.nodes.filter((node) => selectedNodeIds.has(node.id))
      const updates = computeDistributeUpdates(selected, getFrameMap(store), axis)
      applyPositionUpdates(updates)
    },
    [applyPositionUpdates, readOnly, selectedNodeIds],
  )

  const applyGrid = useCallback(() => {
    if (readOnly) return
    const store = useActivityStore.getState()
    const selected = store.nodes.filter((node) => selectedNodeIds.has(node.id))
    const updates = computeGridUpdates(selected, getFrameMap(store))
    applyPositionUpdates(updates)
  }, [applyPositionUpdates, readOnly, selectedNodeIds])

  const createFrameFromSelection = useCallback(() => {
    if (readOnly) return
    const ids = [...selectedNodeIds].filter((id) =>
      useActivityStore.getState().nodes.some((node) => node.id === id),
    )
    if (!ids.length) return
    const frameId = useActivityStore.getState().createFrameFromNodes(ids)
    if (!frameId) return
    pendingSelectionRef.current = new Set([frameId])
    void fitView({
      nodes: [{ id: frameId }],
      padding: 0.16,
      duration: 250,
    })
  }, [fitView, readOnly, selectedNodeIds])

  const autoLayoutFrame = useCallback((frameId: string) => {
    if (readOnly) return
    const store = useActivityStore.getState()
    const frame = getFrameById(store, frameId)
    if (!frame) return
    const updates = computeFrameLayout(frame, store.nodes, store.edges)
    applyPositionUpdates(updates)
  }, [applyPositionUpdates, readOnly])

  const focusOutlineNode = useCallback(
    (nodeId: string) => {
      const exists = getNodeById(useActivityStore.getState(), nodeId)
      if (!exists) return
      const selected = new Set([nodeId])
      setNodes((previous) =>
        previous.map((node) => ({ ...node, selected: selected.has(node.id) })),
      )
      setFlowEdges((previous) => {
        let changed = false
        const next = previous.map((edge) => {
          if (!edge.selected) return edge
          changed = true
          return applyEdgeSelectionStyle({ ...edge, selected: false })
        })
        return changed ? next : previous
      })
      useActivityUiStore.getState().setSelection(selected, [])
      void fitView({
        nodes: [{ id: nodeId }],
        padding: 0.35,
        duration: 250,
      })
    },
    [fitView],
  )

  const focusOutlineFrame = useCallback(
    (frameId: string) => {
      const exists = getFrameById(useActivityStore.getState(), frameId)
      if (!exists) return
      const selected = new Set([frameId])
      setNodes((previous) =>
        previous.map((node) => ({ ...node, selected: selected.has(node.id) })),
      )
      useActivityUiStore.getState().setSelection(selected, [])
      void fitView({
        nodes: [{ id: frameId }],
        padding: 0.14,
        duration: 250,
      })
    },
    [fitView],
  )

  const moveFrameOrder = useCallback((frameId: string, direction: -1 | 1) => {
    const store = useActivityStore.getState()
    const ids = store.frames.map((frame) => frame.id)
    const index = ids.indexOf(frameId)
    const target = index + direction
    if (index < 0 || target < 0 || target >= ids.length) return
    const next = [...ids]
    const [moved] = next.splice(index, 1)
    if (!moved) return
    next.splice(target, 0, moved)
    store.reorderFrames(next)
  }, [])

  const fitAll = useCallback(() => {
    void fitView({ padding: 0.14, duration: 300, minZoom: 0.35, maxZoom: 1.6 }).then(() => {
      const viewport = getViewport()
      setZoomVars(viewport.zoom, viewport.x, viewport.y)
    })
  }, [fitView, getViewport, setZoomVars])

  const fitSelection = useCallback(() => {
    if (!selectedNodeIds.size) return
    void fitView({
      nodes: [...selectedNodeIds].map((id) => ({ id })),
      padding: 0.2,
      duration: 200,
    })
  }, [fitView, selectedNodeIds])

  const handleReconnect: OnReconnect<ActivityFlowEdge> = (oldEdge, newConnection) => {
    if (readOnly) return
    if (!newConnection.source || !newConnection.target) return
    useActivityStore.getState().reconnectEdge(oldEdge.id, {
      source: newConnection.source,
      target: newConnection.target,
      sourceHandle: newConnection.sourceHandle ?? undefined,
      targetHandle: newConnection.targetHandle ?? undefined,
    })
    closeEdgeMenu()
    setNodeMenu(null)
  }

  const isValidConnection = useCallback((connection: Connection | Edge) => {
    if (!connection.source || !connection.target) return false
    return connection.source !== connection.target
  }, [])

  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false
      if (target.isContentEditable) return true
      const tag = target.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    }
    const clearSelection = () => {
      setNodes((previous) => {
        let changed = false
        const next = previous.map((node) => {
          if (!node.selected) return node
          changed = true
          return { ...node, selected: false }
        })
        return changed ? next : previous
      })
      setFlowEdges((previous) => {
        let changed = false
        const next = previous.map((edge) => {
          if (!edge.selected) return edge
          changed = true
          return applyEdgeSelectionStyle({ ...edge, selected: false })
        })
        return changed ? next : previous
      })
      useActivityUiStore.getState().clearSelection()
    }
    const selectAll = () => {
      const ids = new Set(
        nodesRef.current
          .filter((node) => node.type === 'frame' || !node.parentId)
          .map((node) => node.id),
      )
      setNodes((previous) =>
        previous.map((node) => ({ ...node, selected: ids.has(node.id) })),
      )
      setFlowEdges((previous) => {
        let changed = false
        const next = previous.map((edge) => {
          if (!edge.selected) return edge
          changed = true
          return applyEdgeSelectionStyle({ ...edge, selected: false })
        })
        return changed ? next : previous
      })
      useActivityUiStore.getState().setSelection(ids, [])
    }
    const moveSelection = (dx: number, dy: number) => {
      const selected = nodesRef.current.filter((node) => node.selected)
      if (!selected.length) return false
      const frameIds = new Set(
        selected.filter((node) => node.type === 'frame').map((node) => node.id),
      )
      const entries = new Map<string, { x: number; y: number }>()
      for (const node of selected) {
        if (
          node.type === 'activity' &&
          node.parentId &&
          frameIds.has(node.parentId)
        ) {
          continue
        }
        entries.set(node.id, { x: node.position.x + dx, y: node.position.y + dy })
      }
      if (!entries.size) return false
      setNodes((previous) =>
        previous.map((node) => {
          const entry = entries.get(node.id)
          return entry ? { ...node, position: entry } : node
        }),
      )
      commitGraphPositions(entries)
      return true
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      if (isEditable(event.target)) return
      if (
        event.target instanceof Element &&
        event.target.closest('.node-desc-popover, .term-ref-popover')
      ) {
        return
      }
      const mod = event.ctrlKey || event.metaKey
      const key = event.key
      const lower = key.toLowerCase()
      if (mod && lower === 's') return
      if (mod && lower === 'z') {
        if (readOnly) return
        event.preventDefault()
        const store = useActivityStore.getState()
        if (event.shiftKey) store.redo()
        else store.undo()
        closeEdgeMenu()
        setNodeMenu(null)
        return
      }
      if (mod && lower === 'y') {
        if (readOnly) return
        event.preventDefault()
        useActivityStore.getState().redo()
        closeEdgeMenu()
        setNodeMenu(null)
        return
      }
      if (mod && lower === 'a') {
        if (readOnly) return
        event.preventDefault()
        selectAll()
        return
      }
      if (mod && lower === 'c') {
        if (readOnly || !nodesRef.current.some((node) => node.selected)) return
        event.preventDefault()
        copySelection()
        return
      }
      if (mod && lower === 'x') {
        if (readOnly || !nodesRef.current.some((node) => node.selected)) return
        event.preventDefault()
        cutSelection()
        return
      }
      if (mod && lower === 'v') {
        if (readOnly) return
        event.preventDefault()
        void pasteFromClipboard()
        return
      }
      if (mod && lower === 'd') {
        if (readOnly || !nodesRef.current.some((node) => node.selected)) return
        event.preventDefault()
        duplicateSelection()
        return
      }
      if (key === 'Escape') {
        if (edgeMenu || nodeMenu) {
          event.preventDefault()
          closeEdgeMenu()
          setNodeMenu(null)
          return
        }
        if (selectionMode || frameDrawMode) {
          event.preventDefault()
          setSelectionMode(false)
          setFrameDrawMode(false)
          setDrawRect(null)
          return
        }
        if (
          !readOnly &&
          (nodesRef.current.some((node) => node.selected) ||
            flowEdgesRef.current.some((edge) => edge.selected))
        ) {
          event.preventDefault()
          clearSelection()
        }
        return
      }
      if (mod && (key === '=' || key === '+')) {
        event.preventDefault()
        void zoomIn({ duration: 150 })
        return
      }
      if (mod && key === '-') {
        event.preventDefault()
        void zoomOut({ duration: 150 })
        return
      }
      if (event.altKey && key === '0') {
        event.preventDefault()
        void zoomTo(1, { duration: 150 })
        return
      }
      if (event.altKey && key === '1') {
        event.preventDefault()
        fitAll()
        return
      }
      if (event.altKey && key === '2') {
        event.preventDefault()
        fitSelection()
        return
      }
      if (
        !readOnly &&
        (key === 'ArrowUp' ||
          key === 'ArrowDown' ||
          key === 'ArrowLeft' ||
          key === 'ArrowRight')
      ) {
        const step = event.shiftKey ? 10 : 1
        const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0
        const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0
        if (moveSelection(dx, dy)) event.preventDefault()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    readOnly,
    fitAll,
    fitSelection,
    zoomIn,
    zoomOut,
    zoomTo,
    edgeMenu,
    nodeMenu,
    selectionMode,
    frameDrawMode,
    commitGraphPositions,
    copySelection,
    cutSelection,
    duplicateSelection,
    pasteFromClipboard,
  ])

  useImperativeHandle(handleRef, () => ({ fitAll }), [fitAll])

  useEffect(() => {
    if (!frameDrawMode || readOnly) return
    let startFlow: { x: number; y: number } | null = null
    let lastFlow: { x: number; y: number } | null = null
    let lastClient: { clientX: number; clientY: number } | null = null
    let gestureActive = false
    let rafId: number | null = null
    let lastPanAt = 0

    const startGesture = () => {
      if (gestureActive) return
      gestureActive = true
      beginGesture()
    }
    const stopGesture = () => {
      if (!gestureActive) return
      gestureActive = false
      endGesture()
    }
    const cancelPanLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    }

    const setOverlay = () => {
      if (!startFlow || !lastFlow) return
      const viewport = getViewport()
      const left = Math.min(startFlow.x, lastFlow.x)
      const top = Math.min(startFlow.y, lastFlow.y)
      const right = Math.max(startFlow.x, lastFlow.x)
      const bottom = Math.max(startFlow.y, lastFlow.y)
      setDrawRect({
        x: viewport.x + left * viewport.zoom,
        y: viewport.y + top * viewport.zoom,
        width: (right - left) * viewport.zoom,
        height: (bottom - top) * viewport.zoom,
      })
    }

    const panTick = (time: number) => {
      rafId = null
      if (!startFlow || !lastClient) return
      const bounds = canvasRef.current?.getBoundingClientRect()
      if (!bounds) return
      const edge = 20
      const maxStep = 30
      let dx = 0
      let dy = 0
      if (lastClient.clientX < bounds.left + edge) {
        dx = -Math.min(maxStep, bounds.left + edge - lastClient.clientX)
      } else if (lastClient.clientX > bounds.right - edge) {
        dx = Math.min(maxStep, lastClient.clientX - (bounds.right - edge))
      }
      if (lastClient.clientY < bounds.top + edge) {
        dy = -Math.min(maxStep, bounds.top + edge - lastClient.clientY)
      } else if (lastClient.clientY > bounds.bottom - edge) {
        dy = Math.min(maxStep, lastClient.clientY - (bounds.bottom - edge))
      }
      if (dx !== 0 || dy !== 0) {
        if (time - lastPanAt >= 30) {
          lastPanAt = time
          const viewport = getViewport()
          const zoom = viewport.zoom || 1
          void setViewport({
            x: viewport.x + dx,
            y: viewport.y + dy,
            zoom: viewport.zoom,
          })
          if (lastFlow) {
            lastFlow = { x: lastFlow.x - dx / zoom, y: lastFlow.y - dy / zoom }
            setOverlay()
          }
        }
        rafId = requestAnimationFrame(panTick)
      }
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      const target = event.target
      if (!(target instanceof Element) || !target.closest('.react-flow__pane')) return
      event.preventDefault()
      event.stopPropagation()
      const bounds = canvasRef.current?.getBoundingClientRect()
      if (!bounds) return
      const flow = screenToFlowPosition({ x: event.clientX, y: event.clientY })
      startFlow = flow
      lastFlow = { ...flow }
      lastClient = { clientX: event.clientX, clientY: event.clientY }
      setDrawRect({
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
        width: 0,
        height: 0,
      })
      startGesture()
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!startFlow) return
      lastClient = { clientX: event.clientX, clientY: event.clientY }
      lastFlow = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      })
      setOverlay()
      if (rafId === null) rafId = requestAnimationFrame(panTick)
    }

    const onPointerUp = (event: PointerEvent) => {
      if (!startFlow) return
      const origin = startFlow
      const end = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      })
      startFlow = null
      lastFlow = null
      lastClient = null
      cancelPanLoop()
      setDrawRect(null)
      setFrameDrawMode(false)
      stopGesture()
      const left = Math.min(origin.x, end.x)
      const top = Math.min(origin.y, end.y)
      const right = Math.max(origin.x, end.x)
      const bottom = Math.max(origin.y, end.y)
      const zoom = getViewport().zoom || 1
      if ((right - left) * zoom < 16 || (bottom - top) * zoom < 16) return
      useActivityStore.getState().addFrame({
        x: Math.round(left),
        y: Math.round(top),
        width: Math.round(right - left),
        height: Math.round(bottom - top),
      })
    }

    const onPointerCancel = () => {
      startFlow = null
      lastFlow = null
      lastClient = null
      cancelPanLoop()
      setDrawRect(null)
      setFrameDrawMode(false)
      stopGesture()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onPointerCancel()
    }

    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointercancel', onPointerCancel, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      cancelPanLoop()
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointermove', onPointerMove, true)
      window.removeEventListener('pointerup', onPointerUp, true)
      window.removeEventListener('pointercancel', onPointerCancel, true)
      window.removeEventListener('keydown', onKeyDown, true)
      stopGesture()
    }
  }, [
    frameDrawMode,
    screenToFlowPosition,
    getViewport,
    setViewport,
    readOnly,
    beginGesture,
    endGesture,
  ])

  return (
    <div
      ref={canvasRef}
      className={clsx(
        'activity-canvas',
        selectionMode && 'selection-mode',
        frameDrawMode && 'frame-draw-mode',
        readOnly && 'is-readonly',
      )}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPointerMove={(event) => {
        lastPointerClientRef.current = {
          x: event.clientX,
          y: event.clientY,
        }
      }}
    >
      <FlowReadOnlyContext.Provider value={readOnly}>
        <FlowInteractionContext.Provider value={interaction}>
          <ReactFlow
            nodes={nodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={handleNodesChange}
            onEdgesChange={handleEdgesChange}
            onBeforeDelete={readOnly ? undefined : handleBeforeDelete}
            connectionMode={ConnectionMode.Loose}
            connectionLineType={ConnectionLineType.SmoothStep}
            connectionRadius={24}
            isValidConnection={isValidConnection}
            nodesConnectable={!readOnly}
            edgesReconnectable={!readOnly}
            reconnectRadius={18}
            onReconnect={readOnly ? undefined : handleReconnect}
            connectOnClick={!readOnly}
            elementsSelectable
            selectionOnDrag={!readOnly && selectionMode && !frameDrawMode}
            panOnDrag={!selectionMode && !frameDrawMode}
            nodesDraggable={!readOnly && !selectionMode && !frameDrawMode}
            selectionMode={SelectionMode.Partial}
            onSelectionStart={(event) => {
              selectionStartRef.current = { x: event.clientX, y: event.clientY }
            }}
            onlyRenderVisibleElements={
              frames.length + storeNodes.length + storeEdges.length > 120
            }
            elevateEdgesOnSelect
            onSelectionEnd={(event) => {
              const start = selectionStartRef.current
              selectionStartRef.current = null
              if (readOnly) return
              if (selectionMode) setSelectionMode(false)
              if (!start) return
              const a = screenToFlowPosition({ x: start.x, y: start.y })
              const b = screenToFlowPosition({ x: event.clientX, y: event.clientY })
              const left = Math.min(a.x, b.x)
              const top = Math.min(a.y, b.y)
              const right = Math.max(a.x, b.x)
              const bottom = Math.max(a.y, b.y)
              const toDeselect = new Set<string>()
              for (const node of nodesRef.current) {
                if (node.type !== 'frame' || !node.selected) continue
                const width = node.width ?? node.measured?.width ?? 0
                const height = node.height ?? node.measured?.height ?? 0
                const x = node.position.x
                const y = node.position.y
                const contained =
                  x >= left - 1 &&
                  y >= top - 1 &&
                  x + width <= right + 1 &&
                  y + height <= bottom + 1
                if (!contained) toDeselect.add(node.id)
              }
              if (!toDeselect.size) return
              setNodes((previous) =>
                previous.map((node) =>
                  toDeselect.has(node.id) ? { ...node, selected: false } : node,
                ),
              )
            }}
            minZoom={0.2}
            maxZoom={2}
            deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
            onConnect={readOnly ? undefined : onConnect}
            onConnectStart={
              readOnly
                ? undefined
                : () => {
                    setConnecting(true)
                  }
            }
            onConnectEnd={
              readOnly
                ? undefined
                : () => {
                    setConnecting(false)
                    setConnectTargetId(null)
                  }
            }
            onEdgeClick={readOnly ? undefined : onEdgeClick}
            onEdgeDoubleClick={readOnly ? undefined : onEdgeDoubleClick}
            onPaneClick={() => {
              closeEdgeMenu()
              setNodeMenu(null)
            }}
            onNodeClick={handleNodeClick}
            onNodeDoubleClick={() => {
              closeEdgeMenu()
              setNodeMenu(null)
              if (readOnly) {
                const viewport = getViewport()
                if (Math.abs(viewport.zoom - 1) < 0.01) {
                  fitAll()
                } else {
                  void zoomTo(1, { duration: 200 })
                }
              }
            }}
            onMoveStart={() => {
              closeEdgeMenu()
              setNodeMenu(null)
              beginGesture()
            }}
            onMove={(_event, viewport) => {
              setZoomVars(viewport.zoom, viewport.x, viewport.y)
              window.dispatchEvent(new Event('flow-viewport-change'))
            }}
            onMoveEnd={(_event, viewport) => {
              endGesture()
              if (viewportKey) writeFlowViewport(viewportKey, viewport)
            }}
            onNodeDragStart={readOnly ? undefined : onNodeDragStart}
            onNodeDrag={readOnly ? undefined : onNodeDrag}
            onNodeDragStop={readOnly ? undefined : onNodeDragStop}
          >
            {minimapOpen ? (
              <MiniMap
                className="flow-minimap"
                position="bottom-left"
                style={{ width: 168, height: 112 }}
                pannable
                zoomable
                nodeColor={(node) =>
                  node.type === 'frame'
                    ? '#cbd5e1'
                    : node.selected
                      ? '#2563eb'
                      : '#60a5fa'
                }
                nodeStrokeWidth={2}
                bgColor="var(--bg-elevated)"
                maskColor="rgba(15, 23, 42, 0.14)"
                ariaLabel="流程小地图"
              />
            ) : null}
          </ReactFlow>
        </FlowInteractionContext.Provider>
      </FlowReadOnlyContext.Provider>

      {drawRect ? (
        <div
          className="frame-draw-rect"
          style={{
            left: `${drawRect.x}px`,
            top: `${drawRect.y}px`,
            width: `${drawRect.width}px`,
            height: `${drawRect.height}px`,
          }}
        />
      ) : null}

      {guideLinesX.map((line) => (
        <div
          key={`x-${line}`}
          className="align-guide vertical"
          style={{ left: `${line}px` }}
        />
      ))}
      {guideLinesY.map((line) => (
        <div
          key={`y-${line}`}
          className="align-guide horizontal"
          style={{ top: `${line}px` }}
        />
      ))}

      {dropPreview ? (
        <div
          className="drop-ghost"
          style={{
            left: `${dropPreview.clientX + 12}px`,
            top: `${dropPreview.clientY + 12}px`,
          }}
        >
          {dropPreview.kind === 'term' ? '术语节点' : '新节点'}
        </div>
      ) : null}

      {edgeMenu && menuEdge ? (
        <ActivityEdgePopover
          x={edgeMenu.x}
          y={edgeMenu.y}
          edgeType={menuEdge.type}
          edgeRoute={menuEdge.route ?? 'rounded'}
          labelDraft={edgeLabelDraft}
          onLabelChange={setEdgeLabelDraft}
          onSaveLabel={saveEdgeLabel}
          onSetType={applyEdgeType}
          onSetRoute={applyEdgeRoute}
          autoFocusLabel={edgeLabelFocus}
          onInsertNode={insertNodeOnMenuEdge}
        />
      ) : null}

      {nodeMenu && menuNode ? (() => {
        const menuShape = menuNode.shape ?? defaultActivityShape(menuNode.kind)
        const canManageTabs =
          !readOnly &&
          !menuNode.termRef &&
          menuNode.kind !== 'decision' &&
          menuShape !== 'circle'
        return (
          <ActivityNodePopover
            x={nodeMenu.x}
            y={nodeMenu.y}
            theme={menuNode.theme}
            shape={menuShape}
            canManageTabs={canManageTabs}
            onSetTheme={(theme) => {
              useActivityStore.getState().setNodeTheme(menuNode.id, theme)
            }}
            onSetShape={
              readOnly || menuNode.termRef
                ? undefined
                : (shape) => {
                    useActivityStore.getState().setNodeShape(menuNode.id, shape)
                  }
            }
            onAddTab={() => {
              useActivityStore.getState().addNodeTab(menuNode.id)
              setNodeMenu(null)
            }}
            onRemoveKeepingConnections={
              readOnly
                ? undefined
                : () => {
                    useActivityStore
                      .getState()
                      .removeNodeKeepingConnections(menuNode.id)
                    setNodeMenu(null)
                  }
            }
          />
        )
      })() : null}

      {selectedActivityNodes.length >= 2 && !readOnly ? (
        <div className="flow-selection-toolbar" role="toolbar" aria-label="对齐与布局">
          <button type="button" title="左对齐" onClick={() => applyAlign('left')}>左对齐</button>
          <button type="button" title="水平居中" onClick={() => applyAlign('hcenter')}>水平居中</button>
          <button type="button" title="右对齐" onClick={() => applyAlign('right')}>右对齐</button>
          <button type="button" title="顶对齐" onClick={() => applyAlign('top')}>顶对齐</button>
          <button type="button" title="垂直居中" onClick={() => applyAlign('vcenter')}>垂直居中</button>
          <button type="button" title="底对齐" onClick={() => applyAlign('bottom')}>底对齐</button>
          <span className="flow-selection-divider" />
          <button type="button" title="水平等距" onClick={() => applyDistribute('horizontal')}>水平等距</button>
          <button type="button" title="垂直等距" onClick={() => applyDistribute('vertical')}>垂直等距</button>
          <button type="button" title="网格整理" onClick={applyGrid}>整理</button>
          <button type="button" title="将选中节点包进 Frame" onClick={createFrameFromSelection}>成框</button>
        </div>
      ) : null}

      <button
        type="button"
        className={clsx('flow-outline-toggle', outlineOpen && 'active')}
        aria-expanded={outlineOpen}
        onClick={() => setOutlineOpen((value) => !value)}
      >
        {outlineOpen ? '收起大纲' : '流程大纲'}
      </button>

      {outlineOpen ? (
        <aside className="flow-outline-panel" aria-label="流程大纲">
          <div className="flow-outline-title">流程阶段</div>
          {frames.map((frame, index) => {
            const frameNodes = storeNodes
              .filter((node) => node.parentId === frame.id)
              .sort((a, b) => a.y - b.y || a.x - b.x)
            return (
              <section key={frame.id} className="flow-outline-frame">
                <div className="flow-outline-frame-head">
                  <button
                    type="button"
                    className="flow-outline-frame-name"
                    title="定位到画框"
                    onClick={() => focusOutlineFrame(frame.id)}
                  >
                    {String(index + 1).padStart(2, '0')} {frame.title}
                  </button>
                  <span className="flow-outline-count">{frameNodes.length}</span>
                  <button
                    type="button"
                    className="flow-outline-order"
                    title="上移阶段"
                    disabled={index === 0}
                    onClick={() => moveFrameOrder(frame.id, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="flow-outline-order"
                    title="下移阶段"
                    disabled={index === frames.length - 1}
                    onClick={() => moveFrameOrder(frame.id, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="flow-outline-order"
                    title="自动排版本阶段"
                    onClick={() => autoLayoutFrame(frame.id)}
                  >
                    排
                  </button>
                </div>
                {frameNodes.map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    className="flow-outline-node"
                    onClick={() => focusOutlineNode(node.id)}
                  >
                    {node.label}
                  </button>
                ))}
              </section>
            )
          })}
          {storeNodes.some((node) => !node.parentId) ? (
            <section className="flow-outline-frame">
              <div className="flow-outline-frame-head">
                <span className="flow-outline-frame-name">未分组</span>
              </div>
              {storeNodes
                .filter((node) => !node.parentId)
                .map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    className="flow-outline-node"
                    onClick={() => focusOutlineNode(node.id)}
                  >
                    {node.label}
                  </button>
                ))}
            </section>
          ) : null}
        </aside>
      ) : null}

      <FlowZoomBar
        onFitAll={fitAll}
        onFitSelection={fitSelection}
        hasSelection={selectedNodeIds.size > 0}
        minimapOpen={minimapOpen}
        onToggleMinimap={() => {
          setMinimapOpen((previous) => {
            const next = !previous
            writeMinimapOpen(next)
            return next
          })
        }}
      />

      {!readOnly ? (
        <ActivityDock
          selectionMode={selectionMode}
          frameDrawMode={frameDrawMode}
          onToggleSelection={() => {
            setFrameDrawMode(false)
            setSelectionMode((value) => !value)
          }}
          onToggleFrameDraw={() => {
            setSelectionMode(false)
            setFrameDrawMode((value) => !value)
          }}
          onShapeDragStart={onShapeDragStart}
        />
      ) : null}
    </div>
  )
}

/** React Flow provider wrapper for the implementation-flow canvas. */
export const ActivityCanvasContainer = forwardRef<ActivityCanvasHandle, ActivityCanvasContainerProps>(
  function ActivityCanvasContainer(props, ref) {
    return (
      <ReactFlowProvider>
        <ActivityCanvasInner {...props} handleRef={ref} />
      </ReactFlowProvider>
    )
  },
)
