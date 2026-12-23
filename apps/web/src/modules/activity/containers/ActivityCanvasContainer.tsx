import '@xyflow/react/dist/style.css'

import {
  applyEdgeChanges,
  applyNodeChanges,
  ConnectionMode,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeTypes,
  type OnBeforeDelete,
  type OnEdgesChange,
  type OnNodeDrag,
  type OnNodesChange,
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
import { ActivityFrameNodeContainer } from './ActivityFrameNodeContainer'
import { ActivityNodeContainer } from './ActivityNodeContainer'
import { EDGE_STYLES } from '../lib/edgeTheme'
import {
  ACTIVITY_SHAPES,
  activityNodeSize,
  defaultActivityShape,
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

type ActivityFlowEdge = Edge<ActivityEdgeData> & {
  pathOptions?: { borderRadius: number; offset: number }
}

interface AlignBox {
  x: number
  y: number
  w: number
  h: number
}

interface DragSession {
  primaryId: string
  frameIds: Set<string>
  nodeIds: Set<string>
  /** Dragged activity nodes whose parent frame is also being dragged. */
  skipNodeIds: Set<string>
}

export interface ActivityCanvasHandle {
  fitAll: () => void
}

export interface ActivityCanvasContainerProps {
  readOnly?: boolean
}

function sourceHandleOf(handle?: string) {
  if (handle === 'no') return 'connect-right'
  if (handle === 'yes' || handle === 'out' || !handle) return 'connect-bottom'
  return handle
}

function targetHandleOf(handle?: string) {
  if (handle === 'in' || !handle) return 'connect-top'
  return handle
}

const ROUTE_FLOW_TYPES: Record<ActivityEdgeRoute, string> = {
  rounded: 'smoothstep',
  orthogonal: 'step',
  bezier: 'default',
  straight: 'straight',
}

function toFlowEdge(edge: ActivityEdge, selected = false): ActivityFlowEdge {
  const style = EDGE_STYLES[edge.type]
  const route = edge.route ?? 'rounded'
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: sourceHandleOf(edge.sourceHandle),
    targetHandle: targetHandleOf(edge.targetHandle),
    type: ROUTE_FLOW_TYPES[route] ?? 'smoothstep',
    pathOptions: route === 'rounded' ? { borderRadius: 8, offset: 20 } : undefined,
    label: edge.label,
    selected,
    data: { edgeType: edge.type },
    labelStyle: { fill: 'var(--text-muted)', fontSize: 10 },
    labelBgStyle: { fill: 'var(--bg-elevated)', fillOpacity: 0.92 },
    style: {
      stroke: style.color,
      strokeWidth: selected ? 2.1 : 1.6,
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
}

function applyEdgeSelectionStyle(edge: ActivityFlowEdge): ActivityFlowEdge {
  const theme = EDGE_STYLES[edge.data?.edgeType ?? 'flow']
  return {
    ...edge,
    style: {
      stroke: theme.color,
      strokeWidth: edge.selected ? 2.1 : 1.6,
      strokeDasharray: theme.dash,
      ['--edge-color' as string]: theme.color,
    } as CSSProperties,
  }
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
    return {
      id: node.id,
      type: 'activity',
      position: { x: node.x, y: node.y },
      data: node as ActivityNodeData,
      parentId: node.parentId,
      extent: node.parentId ? 'parent' : undefined,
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

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

interface ActivityCanvasInnerProps extends ActivityCanvasContainerProps {
  handleRef: ForwardedRef<ActivityCanvasHandle>
}

function ActivityCanvasInner({ readOnly = false, handleRef }: ActivityCanvasInnerProps) {
  const frames = useActivityStore((state) => state.frames)
  const storeNodes = useActivityStore((state) => state.nodes)
  const storeEdges = useActivityStore((state) => state.edges)
  const addEdge = useActivityStore((state) => state.addEdge)
  const setEdgeLabel = useActivityStore((state) => state.setEdgeLabel)
  const setEdgeType = useActivityStore((state) => state.setEdgeType)
  const setEdgeRoute = useActivityStore((state) => state.setEdgeRoute)

  const { fitView, screenToFlowPosition, getViewport, getNodes } = useReactFlow<ActivityGraphNode>()

  const canvasRef = useRef<HTMLDivElement>(null)
  const [nodes, setNodes] = useState<ActivityGraphNode[]>(() =>
    buildFlowNodes(frames, storeNodes, [], readOnly),
  )
  const [flowEdges, setFlowEdges] = useState<ActivityFlowEdge[]>(() =>
    storeEdges.map((edge) => toFlowEdge(edge)),
  )

  const draggingNodeIdRef = useRef<string | null>(null)
  const dragSessionRef = useRef<DragSession | null>(null)
  const snapDiffRef = useRef({ x: 0, y: 0 })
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

  const [edgeMenu, setEdgeMenu] = useState<{ edgeId: string; x: number; y: number } | null>(
    null,
  )
  const [nodeMenu, setNodeMenu] = useState<{ nodeId: string; x: number; y: number } | null>(
    null,
  )
  const [edgeLabelDraft, setEdgeLabelDraft] = useState('')
  const [selectionMode, setSelectionMode] = useState(false)
  const [frameDrawMode, setFrameDrawMode] = useState(false)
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
    (entries: Map<string, { x: number; y: number }>, snap?: { x: number; y: number }) => {
      if (!entries.size) return
      const store = useActivityStore.getState()
      const frameIds = new Set(store.frames.map((frame) => frame.id))
      const draggedFrameIds = new Set<string>()
      for (const id of entries.keys()) {
        if (frameIds.has(id)) draggedFrameIds.add(id)
      }
      const nextFrames: Array<{ id: string; x: number; y: number }> = []
      const nextNodes: Array<{ id: string; x: number; y: number }> = []
      const snapX = snap?.x ?? 0
      const snapY = snap?.y ?? 0
      for (const [id, position] of entries) {
        const x = position.x + snapX
        const y = position.y + snapY
        if (frameIds.has(id)) {
          nextFrames.push({ id, x, y })
          continue
        }
        const node = store.nodes.find((item) => item.id === id)
        if (!node) continue
        if (node.parentId && draggedFrameIds.has(node.parentId)) continue
        nextNodes.push({ id, x, y })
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

  const interaction = useMemo(
    () => ({ beginGesture, endGesture, previewFrameResize }),
    [beginGesture, endGesture, previewFrameResize],
  )

  useEffect(() => {
    return () => {
      window.clearTimeout(keyboardMoveTimerRef.current)
      setInteractingAttribute(false)
    }
  }, [setInteractingAttribute])

  // Store is the canonical model; mirror it into React Flow's controlled state
  // while preserving selection and measured dimensions owned by the canvas.
  useEffect(() => {
    setNodes((previous) => buildFlowNodes(frames, storeNodes, previous, readOnly))
  }, [frames, storeNodes, readOnly])

  useEffect(() => {
    setFlowEdges((previous) => {
      const selected = new Set(
        previous.filter((edge) => edge.selected).map((edge) => edge.id),
      )
      return storeEdges.map((edge) => toFlowEdge(edge, selected.has(edge.id)))
    })
  }, [storeEdges])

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

  const menuEdge = edgeMenu
    ? storeEdges.find((edge) => edge.id === edgeMenu.edgeId)
    : undefined
  const menuNode = nodeMenu
    ? storeNodes.find((node) => node.id === nodeMenu.nodeId)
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
    for (const change of changes) {
      if (change.type === 'remove') removed.push(change.id)
      else if (change.type === 'position' && change.position) {
        positionUpdates.push({
          id: change.id,
          x: change.position.x,
          y: change.position.y,
        })
      }
    }
    setNodes((previous) => applyNodeChanges(changes, previous))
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
    const sourceNode = useActivityStore
      .getState()
      .nodes.find((node) => node.id === connection.source)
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
    if (readOnly) return
    setNodeMenu(null)
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = 190
    const height = 390
    setEdgeMenu({
      edgeId: edge.id,
      x: Math.max(8, Math.min(event.clientX - rect.left, rect.width - width - 8)),
      y: Math.max(8, Math.min(event.clientY - rect.top, rect.height - height - 8)),
    })
    setEdgeLabelDraft(
      useActivityStore.getState().edges.find((item) => item.id === edge.id)?.label ?? '',
    )
  }

  function saveEdgeLabel() {
    if (!edgeMenu) return
    setEdgeLabel(edgeMenu.edgeId, edgeLabelDraft)
    closeEdgeMenu()
  }

  function applyEdgeType(type: ActivityEdgeType) {
    if (!edgeMenu) return
    setEdgeType(edgeMenu.edgeId, type)
    closeEdgeMenu()
  }

  function applyEdgeRoute(route: ActivityEdgeRoute) {
    if (!edgeMenu) return
    setEdgeRoute(edgeMenu.edgeId, route)
    closeEdgeMenu()
  }

  function frameAtPoint(point: { x: number; y: number }) {
    return useActivityStore
      .getState()
      .frames.find(
        (frame) =>
          point.x >= frame.x &&
          point.x <= frame.x + frame.width &&
          point.y >= frame.y &&
          point.y <= frame.y + frame.height,
      )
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
    const frame = frameAtPoint(point)
    const store = useActivityStore.getState()
    if (frame) {
      const x = clamp(point.x - frame.x - size.width / 2, 16, frame.width - size.width - 16)
      const y = clamp(point.y - frame.y - size.height / 2, 56, frame.height - size.height - 10)
      store.addNode(kind, label, frame.id, x, y, shape, termRef)
      return
    }
    store.addNode(
      kind,
      label,
      undefined,
      point.x - size.width / 2,
      point.y - size.height / 2,
      shape,
      termRef,
    )
  }

  function onShapeDragStart(event: DragEvent<HTMLButtonElement>, shape: ActivityShape) {
    if (!event.dataTransfer) return
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(SHAPE_MIME, shape)
    event.dataTransfer.setData('text/plain', shape)
  }

  function dragType(event: DragEvent<HTMLDivElement>) {
    const types = event.dataTransfer?.types ?? []
    if (types.includes(SHAPE_MIME)) return 'shape'
    if (types.includes(TERM_MIME)) return 'term'
    return null
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (readOnly) return
    if (!dragType(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (readOnly) return
    const type = dragType(event)
    if (!type) return
    event.preventDefault()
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
    const element = canvasRef.current?.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${nodeId}"] .activity-node, .react-flow__node[data-id="${nodeId}"] .frame-node`,
    )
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
      { dx: bestX?.diff ?? 0, dy: bestY?.diff ?? 0, useX: Boolean(bestX), useY: Boolean(bestY) },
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

  function activityBox(
    nodeId: string,
    flowNodesById?: Map<string, ActivityGraphNode>,
  ) {
    const store = useActivityStore.getState()
    const stored = store.nodes.find((node) => node.id === nodeId)
    if (!stored) return null
    const frame = store.frames.find((item) => item.id === stored.parentId)
    const flowNode = flowNodesById
      ? flowNodesById.get(nodeId)
      : getNodes().find((node) => node.id === nodeId)
    return {
      x: (frame?.x ?? 0) + stored.x,
      y: (frame?.y ?? 0) + stored.y,
      w:
        flowNode?.measured?.width ??
        flowNode?.width ??
        activityNodeSize(stored).width,
      h:
        flowNode?.measured?.height ??
        flowNode?.height ??
        activityNodeSize(stored).height,
    }
  }

  const onNodeDragStart: OnNodeDrag<ActivityGraphNode> = (_event, node, draggedNodes) => {
    if (readOnly) return
    beginGesture()
    setNodeMenu(null)
    setGuideLinesX([])
    setGuideLinesY([])
    snapDiffRef.current = { x: 0, y: 0 }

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
    dragSessionRef.current = {
      primaryId: node.id,
      frameIds,
      nodeIds,
      skipNodeIds,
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
    const store = useActivityStore.getState()
    const session = dragSessionRef.current
    if (node.type === 'frame') {
      const frame = store.frames.find((item) => item.id === node.id)
      if (!frame) return
      const draggedFrameIds = session?.frameIds ?? new Set([node.id])
      const otherFrames = store.frames.filter(
        (item) => item.id !== node.id && !draggedFrameIds.has(item.id),
      )
      const validationFrames = store.frames.filter(
        (item) => !draggedFrameIds.has(item.id) || item.id === node.id,
      )
      const targets = otherFrames.map((item) => ({
        x: item.x,
        y: item.y,
        w: item.width,
        h: item.height,
      }))
      applyAlignmentSnap(
        node.id,
        { x: node.position.x, y: node.position.y, w: frame.width, h: frame.height },
        targets,
        (dx, dy) =>
          isFramePositionValid(validationFrames, node.id, {
            x: node.position.x + dx,
            y: node.position.y + dy,
            width: frame.width,
            height: frame.height,
          }),
      )
      return
    }
    if (node.type !== 'activity' || draggingNodeIdRef.current !== node.id) return

    const stored = store.nodes.find((item) => item.id === node.id)
    if (!stored?.parentId) return
    const frame = store.frames.find((item) => item.id === stored.parentId)
    if (!frame) return

    const box: AlignBox = {
      x: frame.x + node.position.x,
      y: frame.y + node.position.y,
      w: node.measured?.width ?? node.width ?? activityNodeSize(stored).width,
      h: node.measured?.height ?? node.height ?? activityNodeSize(stored).height,
    }
    const targets: AlignBox[] = []
    const draggedNodeIds = session?.nodeIds ?? new Set([node.id])
    const flowNodesById = new Map(getNodes().map((item) => [item.id, item]))
    for (const sibling of store.nodes) {
      if (
        sibling.id === node.id ||
        draggedNodeIds.has(sibling.id) ||
        sibling.parentId !== stored.parentId
      ) {
        continue
      }
      const other = activityBox(sibling.id, flowNodesById)
      if (other) targets.push(other)
    }
    applyAlignmentSnap(node.id, box, targets)
  }

  const onNodeDragStop: OnNodeDrag<ActivityGraphNode> = (_event, node, draggedNodes) => {
    if (readOnly) return
    const session = dragSessionRef.current
    const dragged = draggedNodes?.length ? draggedNodes : [node]
    const entries = new Map<string, { x: number; y: number }>()
    for (const item of dragged) {
      if (session?.skipNodeIds.has(item.id)) continue
      entries.set(item.id, { x: item.position.x, y: item.position.y })
    }
    if (!entries.size) {
      entries.set(node.id, { x: node.position.x, y: node.position.y })
    }
    const snap = snapDiffRef.current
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
    endGesture()
  }

  const fitAll = useCallback(() => {
    void fitView({ padding: 0.14, duration: 300, minZoom: 0.35, maxZoom: 1.6 })
  }, [fitView])

  useImperativeHandle(handleRef, () => ({ fitAll }), [fitAll])

  useEffect(() => {
    if (!frameDrawMode || readOnly) return
    let start: { clientX: number; clientY: number } | null = null
    let gestureActive = false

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

    const localPoint = (event: PointerEvent) => {
      const bounds = canvasRef.current?.getBoundingClientRect()
      if (!bounds) return null
      return {
        x: Math.min(Math.max(event.clientX - bounds.left, 0), bounds.width),
        y: Math.min(Math.max(event.clientY - bounds.top, 0), bounds.height),
        bounds,
      }
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      const target = event.target
      if (!(target instanceof Element) || !target.closest('.react-flow__pane')) return
      event.preventDefault()
      event.stopPropagation()
      const point = localPoint(event)
      if (!point) return
      start = { clientX: event.clientX, clientY: event.clientY }
      setDrawRect({ x: point.x, y: point.y, width: 0, height: 0 })
      startGesture()
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!start) return
      const point = localPoint(event)
      if (!point) return
      const sx = start.clientX - point.bounds.left
      const sy = start.clientY - point.bounds.top
      setDrawRect({
        x: Math.min(sx, point.x),
        y: Math.min(sy, point.y),
        width: Math.abs(point.x - sx),
        height: Math.abs(point.y - sy),
      })
    }

    const onPointerUp = (event: PointerEvent) => {
      if (!start) return
      const point = localPoint(event)
      const origin = start
      start = null
      setDrawRect(null)
      setFrameDrawMode(false)
      stopGesture()
      if (!point) return
      const sx = origin.clientX - point.bounds.left
      const sy = origin.clientY - point.bounds.top
      const left = Math.min(sx, point.x)
      const top = Math.min(sy, point.y)
      const right = Math.max(sx, point.x)
      const bottom = Math.max(sy, point.y)
      if (right - left < 16 || bottom - top < 16) return

      const first = screenToFlowPosition({
        x: point.bounds.left + left,
        y: point.bounds.top + top,
      })
      const second = screenToFlowPosition({
        x: point.bounds.left + right,
        y: point.bounds.top + bottom,
      })
      useActivityStore.getState().addFrame({
        x: Math.round(first.x),
        y: Math.round(first.y),
        width: Math.round(second.x - first.x),
        height: Math.round(second.y - first.y),
      })
    }

    const onPointerCancel = () => {
      start = null
      setDrawRect(null)
      setFrameDrawMode(false)
      stopGesture()
    }

    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointercancel', onPointerCancel, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointermove', onPointerMove, true)
      window.removeEventListener('pointerup', onPointerUp, true)
      window.removeEventListener('pointercancel', onPointerCancel, true)
      stopGesture()
    }
  }, [frameDrawMode, screenToFlowPosition, readOnly, beginGesture, endGesture])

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
      onDrop={handleDrop}
    >
      <FlowReadOnlyContext.Provider value={readOnly}>
        <FlowInteractionContext.Provider value={interaction}>
          <ReactFlow
            nodes={nodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            onNodesChange={handleNodesChange}
            onEdgesChange={handleEdgesChange}
            onBeforeDelete={readOnly ? undefined : handleBeforeDelete}
            connectionMode={ConnectionMode.Loose}
            nodesConnectable={!readOnly}
            edgesReconnectable={false}
            elementsSelectable
            selectionOnDrag={!readOnly && selectionMode && !frameDrawMode}
            panOnDrag={!selectionMode && !frameDrawMode}
            nodesDraggable={!readOnly && !selectionMode && !frameDrawMode}
            selectionMode={SelectionMode.Partial}
            onSelectionEnd={() => {
              if (!readOnly) setSelectionMode(false)
            }}
            minZoom={0.2}
            maxZoom={2}
            deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
            onConnect={readOnly ? undefined : onConnect}
            onEdgeClick={readOnly ? undefined : onEdgeClick}
            onPaneClick={() => {
              closeEdgeMenu()
              setNodeMenu(null)
            }}
            onNodeClick={handleNodeClick}
            onNodeDoubleClick={() => {
              closeEdgeMenu()
              setNodeMenu(null)
            }}
            onMoveStart={() => {
              closeEdgeMenu()
              setNodeMenu(null)
              beginGesture()
            }}
            onMoveEnd={() => endGesture()}
            onNodeDragStart={readOnly ? undefined : onNodeDragStart}
            onNodeDrag={readOnly ? undefined : onNodeDrag}
            onNodeDragStop={readOnly ? undefined : onNodeDragStop}
          />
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
            canManageTabs={canManageTabs}
            onSetTheme={(theme) => {
              useActivityStore.getState().setNodeTheme(menuNode.id, theme)
            }}
            onAddTab={() => {
              useActivityStore.getState().addNodeTab(menuNode.id)
              setNodeMenu(null)
            }}
          />
        )
      })() : null}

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
