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
  const removeNode = useActivityStore((state) => state.removeNode)
  const removeEdge = useActivityStore((state) => state.removeEdge)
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
  const snapDiffRef = useRef({ x: 0, y: 0 })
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
    for (const change of changes) {
      if (change.type === 'remove') removed.push(change.id)
    }
    setNodes((previous) => applyNodeChanges(changes, previous))
    if (!removed.length) return
    const store = useActivityStore.getState()
    const removedFrames = new Set(
      removed.filter((id) => store.frames.some((frame) => frame.id === id)),
    )
    for (const id of removedFrames) store.removeFrame(id)
    for (const id of removed) {
      if (removedFrames.has(id)) continue
      const node = store.nodes.find((item) => item.id === id)
      // Deleting a frame keeps its child content, even if the marquee also
      // selected the children together with the frame.
      if (node?.parentId && removedFrames.has(node.parentId)) continue
      removeNode(id)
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
    for (const id of removed) removeEdge(id)
  }

  function onConnect(connection: Connection) {
    if (readOnly) return
    if (!connection.source || !connection.target) return
    if (connection.source === connection.target) return
    const handle = connection.sourceHandle ?? undefined
    const type: ActivityEdgeType =
      handle === 'yes' ? 'yes' : handle === 'no' ? 'no' : 'flow'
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

  function applyAlignmentSnap(nodeId: string, box: AlignBox, targets: AlignBox[]) {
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

    snapDiffRef.current = { x: bestX?.diff ?? 0, y: bestY?.diff ?? 0 }
    setSnapOffset(nodeId, snapDiffRef.current.x, snapDiffRef.current.y)
    const nextGuideX = [...linesX].map((line) => viewport.x + line * viewport.zoom)
    const nextGuideY = [...linesY].map((line) => viewport.y + line * viewport.zoom)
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

  const onNodeDragStart: OnNodeDrag<ActivityGraphNode> = (_event, node) => {
    if (readOnly) return
    setNodeMenu(null)
    setGuideLinesX([])
    setGuideLinesY([])
    snapDiffRef.current = { x: 0, y: 0 }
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
    if (node.type === 'frame') {
      const frame = store.frames.find((item) => item.id === node.id)
      if (!frame) return
      const targets = store.frames
        .filter((item) => item.id !== node.id)
        .map((item) => ({ x: item.x, y: item.y, w: item.width, h: item.height }))
      applyAlignmentSnap(
        node.id,
        { x: node.position.x, y: node.position.y, w: frame.width, h: frame.height },
        targets,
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
    const flowNodesById = new Map(getNodes().map((item) => [item.id, item]))
    for (const sibling of store.nodes) {
      if (sibling.id === node.id || sibling.parentId !== stored.parentId) continue
      const other = activityBox(sibling.id, flowNodesById)
      if (other) targets.push(other)
    }
    applyAlignmentSnap(node.id, box, targets)
  }

  const onNodeDragStop: OnNodeDrag<ActivityGraphNode> = (_event, node) => {
    if (readOnly) return
    const store = useActivityStore.getState()
    if (node.type === 'frame') {
      const frame = store.frames.find((item) => item.id === node.id)
      setSnapOffset(node.id, 0, 0)
      if (frame) {
        store.finishFrameDrag(frame.id, {
          x: node.position.x + snapDiffRef.current.x,
          y: node.position.y + snapDiffRef.current.y,
        })
      }
      snapDiffRef.current = { x: 0, y: 0 }
      setGuideLinesX([])
      setGuideLinesY([])
      return
    }

    const id = draggingNodeIdRef.current
    if (id) setSnapOffset(id, 0, 0)
    if (id) {
      const x = node.position.x + snapDiffRef.current.x
      const y = node.position.y + snapDiffRef.current.y
      setNodes((previous) =>
        previous.map((item) =>
          item.id === id ? { ...item, position: { x, y } } : item,
        ),
      )
      store.setNodePosition(id, x, y)
    }
    draggingNodeIdRef.current = null
    snapDiffRef.current = { x: 0, y: 0 }
    setGuideLinesX([])
    setGuideLinesY([])
  }

  const fitAll = useCallback(() => {
    void fitView({ padding: 0.14, duration: 300, minZoom: 0.35, maxZoom: 1.6 })
  }, [fitView])

  useImperativeHandle(handleRef, () => ({ fitAll }), [fitAll])

  useEffect(() => {
    if (!frameDrawMode || readOnly) return
    let start: { clientX: number; clientY: number } | null = null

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
    }
  }, [frameDrawMode, screenToFlowPosition, readOnly])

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
        <ReactFlow
          nodes={nodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          onNodesChange={handleNodesChange}
          onEdgesChange={handleEdgesChange}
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
          }}
          onNodeDragStart={readOnly ? undefined : onNodeDragStart}
          onNodeDrag={readOnly ? undefined : onNodeDrag}
          onNodeDragStop={readOnly ? undefined : onNodeDragStop}
        />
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
