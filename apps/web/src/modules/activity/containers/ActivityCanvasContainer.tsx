import '@xyflow/react/dist/style.css'

import {
  applyEdgeChanges,
  applyNodeChanges,
  ConnectionMode,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeTypes,
  type OnEdgesChange,
  type OnNodeDrag,
  type OnNodesChange,
} from '@xyflow/react'
import { DND_MIME } from '@custom-notes/shared'
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type DragEvent,
  type ForwardedRef,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { ActivityDock } from '../components/ActivityDock'
import { ActivityEdgePopover } from '../components/ActivityEdgePopover'
import { ActivityFrameNodeContainer } from './ActivityFrameNodeContainer'
import { ActivityNodeContainer } from './ActivityNodeContainer'
import { EDGE_STYLES } from '../lib/edgeTheme'
import { activityToMarkdown } from '../lib/mermaid'
import {
  ACTIVITY_SHAPES,
  activityNodeSize,
  FRAME_GAP,
  useActivityStore,
  type ActivityEdge,
  type ActivityEdgeType,
  type ActivityFrame,
  type ActivityNode,
  type ActivityShape,
  type FrameRect,
} from '../store/activityStore'
import type {
  ActivityEdgeData,
  ActivityGraphNode,
  ActivityNodeData,
  FrameNodeData,
} from '../model/flowTypes'
import '../activity.css'

const TERM_MIME = DND_MIME.term
const SHAPE_MIME = DND_MIME.shape
const FRAME_MIME = DND_MIME.frame
const SNAP_THRESHOLD = 6

const nodeTypes = {
  frame: ActivityFrameNodeContainer,
  activity: ActivityNodeContainer,
} as unknown as NodeTypes

type ActivityFlowEdge = Edge<ActivityEdgeData> & {
  pathOptions?: { borderRadius: number; offset: number }
}

export interface ActivityCanvasHandle {
  fitAll: () => void
}

export interface ActivityCanvasContainerProps {
  onExport: (markdown: string) => void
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

function toFlowEdge(edge: ActivityEdge, selected = false): ActivityFlowEdge {
  const style = EDGE_STYLES[edge.type]
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: sourceHandleOf(edge.sourceHandle),
    targetHandle: targetHandleOf(edge.targetHandle),
    type: 'smoothstep',
    pathOptions: { borderRadius: 8, offset: 20 },
    label: edge.label,
    selected,
    data: { edgeType: edge.type },
    labelStyle: { fill: '#475569', fontSize: 10 },
    labelBgStyle: { fill: '#ffffff', fillOpacity: 0.9 },
    style: {
      stroke: style.color,
      strokeWidth: 1.6,
      strokeDasharray: style.dash,
    },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: style.color,
      width: 16,
      height: 16,
    },
  }
}

function buildFlowNodes(
  frames: ActivityFrame[],
  nodes: ActivityNode[],
  previous: ActivityGraphNode[] = [],
): ActivityGraphNode[] {
  const previousById = new Map(previous.map((node) => [node.id, node]))
  const frameNodes = frames.map((frame): ActivityGraphNode => {
    const old = previousById.get(frame.id)
    return {
      id: frame.id,
      type: 'frame',
      position: { x: frame.x, y: frame.y },
      data: frame as FrameNodeData,
      draggable: true,
      selectable: true,
      deletable: false,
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
    return {
      id: node.id,
      type: 'activity',
      position: { x: node.x, y: node.y },
      data: node as ActivityNodeData,
      parentId: node.parentId,
      extent: node.parentId ? 'parent' : undefined,
      draggable: true,
      selectable: true,
      zIndex: 2,
      selected: old?.selected ?? false,
      measured: old?.measured,
    }
  })
  return [...frameNodes, ...activityNodes]
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function framesOverlap(a: FrameRect, b: FrameRect) {
  return (
    a.x < b.x + b.width + FRAME_GAP &&
    a.x + a.width + FRAME_GAP > b.x &&
    a.y < b.y + b.height + FRAME_GAP &&
    a.y + a.height + FRAME_GAP > b.y
  )
}

interface ActivityCanvasInnerProps extends ActivityCanvasContainerProps {
  handleRef: ForwardedRef<ActivityCanvasHandle>
}

function ActivityCanvasInner({ onExport, handleRef }: ActivityCanvasInnerProps) {
  const frames = useActivityStore((state) => state.frames)
  const storeNodes = useActivityStore((state) => state.nodes)
  const storeEdges = useActivityStore((state) => state.edges)
  const addEdge = useActivityStore((state) => state.addEdge)
  const removeNode = useActivityStore((state) => state.removeNode)
  const removeEdge = useActivityStore((state) => state.removeEdge)
  const setEdgeLabel = useActivityStore((state) => state.setEdgeLabel)
  const setEdgeType = useActivityStore((state) => state.setEdgeType)

  const { fitView, screenToFlowPosition, getViewport, getNodes } = useReactFlow<ActivityGraphNode>()

  const canvasRef = useRef<HTMLDivElement>(null)
  const [nodes, setNodes] = useState<ActivityGraphNode[]>(() =>
    buildFlowNodes(frames, storeNodes),
  )
  const [flowEdges, setFlowEdges] = useState<ActivityFlowEdge[]>(() =>
    storeEdges.map((edge) => toFlowEdge(edge)),
  )

  const draggingNodeIdRef = useRef<string | null>(null)
  const snapDiffRef = useRef({ x: 0, y: 0 })
  const frameDragStartRef = useRef<ActivityFrame | null>(null)
  const [guideLinesX, setGuideLinesX] = useState<number[]>([])
  const [guideLinesY, setGuideLinesY] = useState<number[]>([])

  const [edgeMenu, setEdgeMenu] = useState<{ edgeId: string; x: number; y: number } | null>(
    null,
  )
  const [edgeLabelDraft, setEdgeLabelDraft] = useState('')

  // Store is the canonical model; mirror it into React Flow's controlled state
  // while preserving selection and measured dimensions owned by the canvas.
  useEffect(() => {
    setNodes((previous) => buildFlowNodes(frames, storeNodes, previous))
  }, [frames, storeNodes])

  useEffect(() => {
    setFlowEdges((previous) => {
      const selected = new Set(
        previous.filter((edge) => edge.selected).map((edge) => edge.id),
      )
      return storeEdges.map((edge) => toFlowEdge(edge, selected.has(edge.id)))
    })
  }, [storeEdges])

  const menuEdge = edgeMenu
    ? storeEdges.find((edge) => edge.id === edgeMenu.edgeId)
    : undefined

  const handleNodesChange: OnNodesChange<ActivityGraphNode> = (changes) => {
    const removed: string[] = []
    for (const change of changes) {
      if (change.type === 'remove') removed.push(change.id)
    }
    setNodes((previous) => applyNodeChanges(changes, previous))
    for (const id of removed) removeNode(id)
  }

  const handleEdgesChange: OnEdgesChange<ActivityFlowEdge> = (changes) => {
    const removed: string[] = []
    for (const change of changes) {
      if (change.type === 'remove') removed.push(change.id)
    }
    setFlowEdges((previous) => applyEdgeChanges(changes, previous))
    for (const id of removed) removeEdge(id)
  }

  function onConnect(connection: Connection) {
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

  function onEdgeClick(event: ReactMouseEvent, edge: Edge) {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const width = 190
    const height = 286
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

  function frameCollides(rect: FrameRect, excludeId?: string) {
    return useActivityStore
      .getState()
      .frames.find((frame) => frame.id !== excludeId && framesOverlap(rect, frame))
  }

  function placeFrameWithoutOverlap(
    x: number,
    y: number,
    width: number,
    height: number,
    excludeId?: string,
  ) {
    let nextX = x
    const nextY = y
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const other = frameCollides({ x: nextX, y: nextY, width, height }, excludeId)
      if (!other) break
      nextX = other.x + other.width + FRAME_GAP
    }
    return { x: nextX, y: nextY }
  }

  function addShapeAt(shape: ActivityShape, label: string, point: { x: number; y: number }) {
    const kind = 'action' as const
    const size = activityNodeSize({ kind, shape })
    const frame = frameAtPoint(point)
    const store = useActivityStore.getState()
    if (frame) {
      const x = clamp(point.x - frame.x - size.width / 2, 16, frame.width - size.width - 16)
      const y = clamp(point.y - frame.y - size.height / 2, 56, frame.height - size.height - 10)
      store.addNode(kind, label, frame.id, x, y, shape)
      return
    }
    store.addNode(kind, label, undefined, point.x - size.width / 2, point.y - size.height / 2, shape)
  }

  function addFrameAt(point: { x: number; y: number }) {
    const position = placeFrameWithoutOverlap(point.x - 260, point.y - 130, 520, 260)
    useActivityStore.getState().addFrame(position.x, position.y)
  }

  function onShapeDragStart(event: DragEvent<HTMLButtonElement>, shape: ActivityShape) {
    if (!event.dataTransfer) return
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(SHAPE_MIME, shape)
    event.dataTransfer.setData('text/plain', shape)
  }

  function onFrameDragStart(event: DragEvent<HTMLButtonElement>) {
    if (!event.dataTransfer) return
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(FRAME_MIME, 'frame')
    event.dataTransfer.setData('text/plain', 'Frame')
  }

  function dragType(event: DragEvent<HTMLDivElement>) {
    const types = event.dataTransfer?.types ?? []
    if (types.includes(SHAPE_MIME)) return 'shape'
    if (types.includes(FRAME_MIME)) return 'frame'
    if (types.includes(TERM_MIME)) return 'term'
    return null
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!dragType(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    const type = dragType(event)
    if (!type) return
    event.preventDefault()
    const point = screenToFlowPosition({ x: event.clientX, y: event.clientY })

    if (type === 'frame') {
      addFrameAt(point)
      return
    }

    if (type === 'shape') {
      const raw = event.dataTransfer?.getData(SHAPE_MIME) ?? ''
      const shape = ACTIVITY_SHAPES.some((item) => item.value === raw)
        ? (raw as ActivityShape)
        : 'rect'
      addShapeAt(shape, '新节点', point)
      return
    }

    const label = event.dataTransfer?.getData('text/plain')?.trim()
    if (!label) return
    addShapeAt('rect', label, point)
  }

  function setSnapOffset(nodeId: string, dx: number, dy: number) {
    const element = canvasRef.current?.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${nodeId}"] .activity-node`,
    )
    if (!element) return
    element.style.setProperty('--snap-dx', `${dx}px`)
    element.style.setProperty('--snap-dy', `${dy}px`)
  }

  function activityBox(nodeId: string) {
    const store = useActivityStore.getState()
    const stored = store.nodes.find((node) => node.id === nodeId)
    if (!stored) return null
    const frame = store.frames.find((item) => item.id === stored.parentId)
    const flowNode = getNodes().find((node) => node.id === nodeId)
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
    setGuideLinesX([])
    setGuideLinesY([])
    snapDiffRef.current = { x: 0, y: 0 }
    if (node.type === 'frame') {
      const frame = useActivityStore.getState().frames.find((item) => item.id === node.id)
      frameDragStartRef.current = frame ? { ...frame } : null
      draggingNodeIdRef.current = null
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
    if (node.type === 'frame') return
    if (node.type !== 'activity' || draggingNodeIdRef.current !== node.id) return

    const store = useActivityStore.getState()
    const stored = store.nodes.find((item) => item.id === node.id)
    if (!stored?.parentId) return
    const frame = store.frames.find((item) => item.id === stored.parentId)
    if (!frame) return

    const box = {
      x: frame.x + node.position.x,
      y: frame.y + node.position.y,
      w: node.measured?.width ?? node.width ?? activityNodeSize(stored).width,
      h: node.measured?.height ?? node.height ?? activityNodeSize(stored).height,
    }
    const viewport = getViewport()
    const threshold = SNAP_THRESHOLD / (viewport.zoom || 1)
    let bestX: { diff: number; line: number } | null = null
    let bestY: { diff: number; line: number } | null = null
    const linesX = new Set<number>()
    const linesY = new Set<number>()

    for (const sibling of store.nodes) {
      if (sibling.id === node.id || sibling.parentId !== stored.parentId) continue
      const other = activityBox(sibling.id)
      if (!other) continue
      const targetX = [other.x, other.x + other.w / 2, other.x + other.w]
      const targetY = [other.y, other.y + other.h / 2, other.y + other.h]
      const sourceX = [box.x, box.x + box.w / 2, box.x + box.w]
      const sourceY = [box.y, box.y + box.h / 2, box.y + box.h]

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
    setSnapOffset(node.id, snapDiffRef.current.x, snapDiffRef.current.y)
    setGuideLinesX([...linesX].map((line) => viewport.x + line * viewport.zoom))
    setGuideLinesY([...linesY].map((line) => viewport.y + line * viewport.zoom))
  }

  const onNodeDragStop: OnNodeDrag<ActivityGraphNode> = (_event, node) => {
    const store = useActivityStore.getState()
    if (node.type === 'frame') {
      const frame = store.frames.find((item) => item.id === node.id)
      if (frame) {
        const start =
          frameDragStartRef.current?.id === frame.id
            ? frameDragStartRef.current
            : { ...frame }
        store.finishFrameDrag(frame.id, { x: node.position.x, y: node.position.y }, start)
      }
      frameDragStartRef.current = null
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
    void fitView({ padding: 0.1, duration: 300, minZoom: 0.35 })
  }, [fitView])

  useImperativeHandle(handleRef, () => ({ fitAll }), [fitAll])

  function exportMermaid() {
    const state = useActivityStore.getState()
    onExport(activityToMarkdown(state.frames, state.nodes, state.edges))
  }

  return (
    <div
      ref={canvasRef}
      className="activity-canvas"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <ReactFlow
        nodes={nodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        connectionMode={ConnectionMode.Loose}
        nodesConnectable
        edgesReconnectable={false}
        minZoom={0.2}
        maxZoom={2}
        deleteKeyCode={['Backspace', 'Delete']}
        onConnect={onConnect}
        onEdgeClick={onEdgeClick}
        onPaneClick={closeEdgeMenu}
        onNodeClick={closeEdgeMenu}
        onMoveStart={closeEdgeMenu}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
      />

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
          labelDraft={edgeLabelDraft}
          onLabelChange={setEdgeLabelDraft}
          onSaveLabel={saveEdgeLabel}
          onSetType={applyEdgeType}
        />
      ) : null}

      <div className="activity-export">
        <button type="button" className="export-button" onClick={exportMermaid}>
          导出 Mermaid
        </button>
      </div>

      <ActivityDock onShapeDragStart={onShapeDragStart} onFrameDragStart={onFrameDragStart} />

      <div className="activity-hint">
        拖拽形状或 Frame 到画布 · 选中节点拖连接点连线 · 拖动节点自动对齐 · 双击改名
      </div>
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
