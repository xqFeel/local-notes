<script setup lang="ts">
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'

import {
  ConnectionMode,
  MarkerType,
  VueFlow,
  useVueFlow,
  type Connection,
  type Edge,
  type EdgeMouseEvent,
  type Node,
  type NodeDragEvent,
} from '@vue-flow/core'
import { computed, nextTick, onMounted, ref } from 'vue'

import {
  ACTIVITY_SHAPES,
  activityNodeSize,
  useActivityStore,
  type ActivityEdge,
  type ActivityEdgeType,
  type ActivityFrame,
  type ActivityNode,
  type ActivityShape,
} from '@/stores/activity'
import { activityToMarkdown } from '@/utils/activityMermaid'

import ActivityFrameNode from './ActivityFrameNode.vue'
import ActivityNodeView from './ActivityNode.vue'

const emit = defineEmits<{ export: [markdown: string] }>()

const TERM_MIME = 'application/x-custom-notes-term'
const SHAPE_MIME = 'application/x-custom-notes-activity-shape'
const FRAME_MIME = 'application/x-custom-notes-activity-frame'
const SNAP_THRESHOLD = 6

const store = useActivityStore()
const {
  fitView,
  getNodes,
  screenToFlowCoordinate,
  viewport,
} = useVueFlow()

const canvasEl = ref<HTMLDivElement | null>(null)
const draggingNodeId = ref<string | null>(null)
const guideLinesX = ref<number[]>([])
const guideLinesY = ref<number[]>([])
const edgeMenu = ref<{ edgeId: string; x: number; y: number } | null>(null)
const edgeLabelDraft = ref('')

const edgeStyles: Record<
  ActivityEdgeType,
  { color: string; dash?: string }
> = {
  flow: { color: '#3b82f6' },
  yes: { color: '#16a34a' },
  no: { color: '#64748b' },
  error: { color: '#dc2626', dash: '6 4' },
  async: { color: '#7c3aed', dash: '2 4' },
  response: { color: '#16a34a', dash: '4 4' },
}

const edgeTypeOptions: Array<{ value: ActivityEdgeType; label: string }> = [
  { value: 'flow', label: '正常流转' },
  { value: 'yes', label: '条件 Yes' },
  { value: 'no', label: '条件 No' },
  { value: 'error', label: '异常' },
  { value: 'async', label: '异步' },
  { value: 'response', label: '响应' },
]

function sourceHandleOf(handle?: string) {
  if (handle === 'no') return 'connect-right'
  if (handle === 'yes' || handle === 'out' || !handle) return 'connect-bottom'
  return handle
}

function targetHandleOf(handle?: string) {
  if (handle === 'in' || !handle) return 'connect-top'
  return handle
}

function toFlowEdge(edge: ActivityEdge): Edge {
  const style = edgeStyles[edge.type]
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: sourceHandleOf(edge.sourceHandle),
    targetHandle: targetHandleOf(edge.targetHandle),
    type: 'smoothstep',
    pathOptions: { borderRadius: 8, offset: 20 },
    label: edge.label,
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

const nodes = computed<Node[]>({
  get: () => {
    void store.version
    const frameNodes: Node[] = store.frames.map((frame) => ({
      id: frame.id,
      type: 'frame',
      position: { x: frame.x, y: frame.y },
      data: frame,
      draggable: true,
      selectable: true,
      deletable: false,
      zIndex: -1,
      style: {
        width: `${frame.width}px`,
        height: `${frame.height}px`,
        pointerEvents: 'none',
      },
    }))
    const activityNodes: Node[] = store.nodes.map((node) => ({
      id: node.id,
      type: 'activity',
      position: { x: node.x, y: node.y },
      data: node,
      parentNode: node.parentId,
      extent: node.parentId ? 'parent' : undefined,
      draggable: true,
      selectable: true,
      zIndex: 2,
    }))
    return [...frameNodes, ...activityNodes]
  },
  set: (value) => {
    const activityItems = value.filter((item) => item.type === 'activity')
    const modelIds = new Set(activityItems.map((item) => item.id))
    const storeIds = new Set(store.nodes.map((node) => node.id))
    const sameMembers =
      modelIds.size === storeIds.size &&
      [...modelIds].every((id) => storeIds.has(id))
    if (sameMembers) return

    const next = store.nodes.filter((node) => modelIds.has(node.id))
    for (const item of activityItems) {
      if (storeIds.has(item.id)) continue
      next.push({
        ...(item.data as ActivityNode),
        id: item.id,
        x: item.position.x,
        y: item.position.y,
      })
    }
    store.nodes = next
    const ids = new Set(next.map((node) => node.id))
    store.edges = store.edges.filter(
      (edge) => ids.has(edge.source) && ids.has(edge.target),
    )
  },
})

const edges = computed<Edge[]>({
  get: () => store.edges.map(toFlowEdge),
  set: (value) => {
    store.edges = value.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type:
        (edge.data?.edgeType as ActivityEdgeType | undefined) ?? 'flow',
      label: typeof edge.label === 'string' ? edge.label : undefined,
      sourceHandle: edge.sourceHandle ?? undefined,
      targetHandle: edge.targetHandle ?? undefined,
    }))
  },
})

function onConnect(connection: Connection) {
  if (!connection.source || !connection.target) return
  if (connection.source === connection.target) return
  const handle = connection.sourceHandle ?? undefined
  const type: ActivityEdgeType =
    handle === 'yes' ? 'yes' : handle === 'no' ? 'no' : 'flow'
  store.addEdge(
    connection.source,
    connection.target,
    type,
    handle,
    connection.targetHandle ?? undefined,
  )
}

const menuEdge = computed(() =>
  edgeMenu.value
    ? store.edges.find((edge) => edge.id === edgeMenu.value?.edgeId)
    : undefined,
)

function eventPoint(event: MouseEvent | TouchEvent) {
  if (event instanceof MouseEvent) {
    return { x: event.clientX, y: event.clientY }
  }
  const touch = event.changedTouches[0] ?? event.touches[0]
  return { x: touch?.clientX ?? 0, y: touch?.clientY ?? 0 }
}

function onEdgeClick({ edge, event }: EdgeMouseEvent) {
  const rect = canvasEl.value?.getBoundingClientRect()
  if (!rect) return
  const point = eventPoint(event)
  const width = 190
  const height = 286
  edgeMenu.value = {
    edgeId: edge.id,
    x: Math.max(8, Math.min(point.x - rect.left, rect.width - width - 8)),
    y: Math.max(8, Math.min(point.y - rect.top, rect.height - height - 8)),
  }
  edgeLabelDraft.value =
    store.edges.find((item) => item.id === edge.id)?.label ?? ''
}

function closeEdgeMenu() {
  edgeMenu.value = null
}

function saveEdgeLabel() {
  if (!edgeMenu.value) return
  store.setEdgeLabel(edgeMenu.value.edgeId, edgeLabelDraft.value)
  closeEdgeMenu()
}

function setEdgeType(type: ActivityEdgeType) {
  if (!edgeMenu.value) return
  store.setEdgeType(edgeMenu.value.edgeId, type)
  closeEdgeMenu()
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function frameAtPoint(point: { x: number; y: number }) {
  return store.frames.find(
    (frame) =>
      point.x >= frame.x &&
      point.x <= frame.x + frame.width &&
      point.y >= frame.y &&
      point.y <= frame.y + frame.height,
  )
}

const FRAME_GAP = 24

function framesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return (
    a.x < b.x + b.width + FRAME_GAP &&
    a.x + a.width + FRAME_GAP > b.x &&
    a.y < b.y + b.height + FRAME_GAP &&
    a.y + a.height + FRAME_GAP > b.y
  )
}

function frameCollides(
  rect: { x: number; y: number; width: number; height: number },
  excludeId?: string,
) {
  return store.frames.find(
    (frame) => frame.id !== excludeId && framesOverlap(rect, frame),
  )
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
    const other = frameCollides(
      { x: nextX, y: nextY, width, height },
      excludeId,
    )
    if (!other) break
    nextX = other.x + other.width + FRAME_GAP
  }
  return { x: nextX, y: nextY }
}

function addShapeAt(
  shape: ActivityShape,
  label: string,
  point: { x: number; y: number },
) {
  const kind = 'action' as const
  const size = activityNodeSize({ kind, shape })
  const frame = frameAtPoint(point)
  if (frame) {
    const x = clamp(
      point.x - frame.x - size.width / 2,
      16,
      frame.width - size.width - 16,
    )
    const y = clamp(
      point.y - frame.y - size.height / 2,
      56,
      frame.height - size.height - 10,
    )
    store.addNode(kind, label, frame.id, x, y, shape)
    return
  }
  store.addNode(
    kind,
    label,
    undefined,
    point.x - size.width / 2,
    point.y - size.height / 2,
    shape,
  )
}

function addFrameAt(point: { x: number; y: number }) {
  const position = placeFrameWithoutOverlap(
    point.x - 260,
    point.y - 130,
    520,
    260,
  )
  store.addFrame(position.x, position.y)
}

function onShapeDragStart(event: DragEvent, shape: ActivityShape) {
  if (!event.dataTransfer) return
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData(SHAPE_MIME, shape)
  event.dataTransfer.setData('text/plain', shape)
}

function onFrameDragStart(event: DragEvent) {
  if (!event.dataTransfer) return
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData(FRAME_MIME, 'frame')
  event.dataTransfer.setData('text/plain', 'Frame')
}

function dragType(event: DragEvent) {
  const types = event.dataTransfer?.types ?? []
  if (types.includes(SHAPE_MIME)) return 'shape'
  if (types.includes(FRAME_MIME)) return 'frame'
  if (types.includes(TERM_MIME)) return 'term'
  return null
}

function onDragOver(event: DragEvent) {
  if (!dragType(event)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}

function onDrop(event: DragEvent) {
  const type = dragType(event)
  if (!type) return
  event.preventDefault()
  const point = screenToFlowCoordinate({
    x: event.clientX,
    y: event.clientY,
  })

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

let snapDiff = { x: 0, y: 0 }

function setSnapOffset(nodeId: string, dx: number, dy: number) {
  const element = canvasEl.value?.querySelector<HTMLElement>(
    `.vue-flow__node[data-id="${nodeId}"] .activity-node`,
  )
  if (!element) return
  element.style.setProperty('--snap-dx', `${dx}px`)
  element.style.setProperty('--snap-dy', `${dy}px`)
}

function activityBox(nodeId: string) {
  const stored = store.nodes.find((node) => node.id === nodeId)
  if (!stored) return null
  const frame = store.frames.find((item) => item.id === stored.parentId)
  const flowNode = getNodes.value.find((node) => node.id === nodeId)
  return {
    x: (frame?.x ?? 0) + stored.x,
    y: (frame?.y ?? 0) + stored.y,
    w: flowNode?.dimensions?.width ?? activityNodeSize(stored).width,
    h: flowNode?.dimensions?.height ?? activityNodeSize(stored).height,
  }
}

function syncFramePosition(id: string, x: number, y: number) {
  const frame = store.frames.find((item) => item.id === id)
  if (!frame) return
  frame.x = x
  frame.y = y
}

let frameDragStart: ActivityFrame | null = null

function onNodeDragStart(event: NodeDragEvent) {
  guideLinesX.value = []
  guideLinesY.value = []
  snapDiff = { x: 0, y: 0 }
  if (event.node.type === 'frame') {
    const frame = store.frames.find((item) => item.id === event.node.id)
    frameDragStart = frame ? { ...frame } : null
    syncFramePosition(event.node.id, event.node.position.x, event.node.position.y)
    draggingNodeId.value = null
    return
  }
  if (event.node.type !== 'activity') {
    draggingNodeId.value = null
    return
  }
  draggingNodeId.value = event.node.id
  setSnapOffset(event.node.id, 0, 0)
}

function onNodeDrag(event: NodeDragEvent) {
  if (event.node.type === 'frame') {
    syncFramePosition(event.node.id, event.node.position.x, event.node.position.y)
    return
  }
  if (
    event.node.type !== 'activity' ||
    draggingNodeId.value !== event.node.id
  ) {
    return
  }
  const stored = store.nodes.find((node) => node.id === event.node.id)
  if (!stored?.parentId) return
  const frame = store.frames.find((item) => item.id === stored.parentId)
  if (!frame) return

  const box = {
    x: frame.x + event.node.position.x,
    y: frame.y + event.node.position.y,
    w: event.node.dimensions?.width ?? activityNodeSize(stored).width,
    h: event.node.dimensions?.height ?? activityNodeSize(stored).height,
  }
  const threshold = SNAP_THRESHOLD / (viewport.value?.zoom || 1)
  let bestX: { diff: number; line: number } | null = null
  let bestY: { diff: number; line: number } | null = null
  const linesX = new Set<number>()
  const linesY = new Set<number>()

  for (const sibling of store.nodes) {
    if (
      sibling.id === event.node.id ||
      sibling.parentId !== stored.parentId
    ) {
      continue
    }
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
        if (!bestX || Math.abs(diff) < Math.abs(bestX.diff)) {
          bestX = { diff, line }
        }
      }
    }
    for (const source of sourceY) {
      for (const line of targetY) {
        const diff = line - source
        if (Math.abs(diff) > threshold) continue
        linesY.add(line)
        if (!bestY || Math.abs(diff) < Math.abs(bestY.diff)) {
          bestY = { diff, line }
        }
      }
    }
  }

  snapDiff = { x: bestX?.diff ?? 0, y: bestY?.diff ?? 0 }
  setSnapOffset(event.node.id, snapDiff.x, snapDiff.y)

  const view = viewport.value
  guideLinesX.value = [...linesX].map((line) => view.x + line * view.zoom)
  guideLinesY.value = [...linesY].map((line) => view.y + line * view.zoom)
}

function onNodeDragStop(event: NodeDragEvent) {
  if (event.node.type === 'frame') {
    const frame = store.frames.find((item) => item.id === event.node.id)
    if (frame) {
      const start = frameDragStart?.id === frame.id ? frameDragStart : null
      const next = {
        x: event.node.position.x,
        y: event.node.position.y,
      }
      if (start) {
        const dx = next.x - start.x
        const dy = next.y - start.y
        for (const other of store.frames) {
          if (other.id === frame.id) continue
          const horizontalOverlap =
            other.x < start.x + start.width &&
            other.x + other.width > start.x
          const verticalOverlap =
            other.y < start.y + start.height &&
            other.y + other.height > start.y

          if (dy > 0 && other.y >= start.y + start.height && horizontalOverlap) {
            other.y += dy
          } else if (
            dy < 0 &&
            other.y + other.height <= start.y &&
            horizontalOverlap
          ) {
            other.y += dy
          }

          if (dx > 0 && other.x >= start.x + start.width && verticalOverlap) {
            other.x += dx
          } else if (
            dx < 0 &&
            other.x + other.width <= start.x &&
            verticalOverlap
          ) {
            other.x += dx
          }
        }
      }
      event.node.position = next
      frame.x = next.x
      frame.y = next.y
    }
    frameDragStart = null
    guideLinesX.value = []
    guideLinesY.value = []
    return
  }
  const id = draggingNodeId.value
  if (id) setSnapOffset(id, 0, 0)
  if (id) {
    const node = getNodes.value.find((item) => item.id === id)
    const stored = store.nodes.find((item) => item.id === id)
    if (node && stored) {
      const x = node.position.x + snapDiff.x
      const y = node.position.y + snapDiff.y
      node.position = { x, y }
      stored.x = x
      stored.y = y
    }
  }
  draggingNodeId.value = null
  snapDiff = { x: 0, y: 0 }
  guideLinesX.value = []
  guideLinesY.value = []
}

let initialFitDone = false

function fitAll() {
  void fitView({ padding: 0.1, duration: 300, minZoom: 0.35 })
}

function fitOnInit() {
  if (initialFitDone) return
  initialFitDone = true
  fitAll()
}

defineExpose({ fitAll })

function exportMermaid() {
  emit(
    'export',
    activityToMarkdown(store.frames, store.nodes, store.edges),
  )
}

onMounted(async () => {
  await nextTick()
  window.setTimeout(() => {
    initialFitDone = true
    fitAll()
  }, 200)
})
</script>

<template>
  <div
    ref="canvasEl"
    class="activity-canvas"
    @dragover="onDragOver"
    @drop="onDrop"
  >
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      :connection-mode="ConnectionMode.Loose"
      :nodes-connectable="true"
      :edges-updatable="false"
      :fit-view-on-init="true"
      :min-zoom="0.2"
      :max-zoom="2"
      :delete-key-code="['Backspace', 'Delete']"
      @connect="onConnect"
      @edge-click="onEdgeClick"
      @pane-click="closeEdgeMenu"
      @node-click="closeEdgeMenu"
      @move-start="closeEdgeMenu"
      @node-drag-start="onNodeDragStart"
      @node-drag="onNodeDrag"
      @node-drag-stop="onNodeDragStop"
      @nodes-initialized="fitOnInit"
      @init="fitOnInit"
    >
      <template #node-frame="nodeProps">
        <ActivityFrameNode v-bind="nodeProps" />
      </template>
      <template #node-activity="nodeProps">
        <ActivityNodeView v-bind="nodeProps" />
      </template>
    </VueFlow>

    <div
      v-for="line in guideLinesX"
      :key="`x-${line}`"
      class="align-guide vertical"
      :style="{ left: `${line}px` }"
    />
    <div
      v-for="line in guideLinesY"
      :key="`y-${line}`"
      class="align-guide horizontal"
      :style="{ top: `${line}px` }"
    />

    <div
      v-if="edgeMenu && menuEdge"
      class="edge-popover"
      :style="{ left: `${edgeMenu.x}px`, top: `${edgeMenu.y}px` }"
      @pointerdown.stop
      @click.stop
    >
      <div class="edge-popover-head">连线</div>
      <div class="edge-label-row">
        <input
          v-model="edgeLabelDraft"
          class="edge-label-input"
          placeholder="添加文字"
          @keydown.enter.prevent="saveEdgeLabel"
        >
        <button type="button" class="edge-label-save" @click="saveEdgeLabel">
          保存
        </button>
      </div>
      <div class="edge-type-list">
        <button
          v-for="option in edgeTypeOptions"
          :key="option.value"
          type="button"
          class="edge-type-item"
          :class="{ active: menuEdge?.type === option.value }"
          @click="setEdgeType(option.value)"
        >
          <span
            class="edge-type-swatch"
            :style="{ background: edgeStyles[option.value].color }"
          />
          <span class="edge-type-label">{{ option.label }}</span>
        </button>
      </div>
    </div>

    <div class="activity-export">
      <button type="button" class="export-button" @click="exportMermaid">
        导出 Mermaid
      </button>
    </div>

    <div class="activity-dock" role="toolbar" aria-label="实现图工具栏">
      <div class="shape-row">
        <button
          v-for="shape in ACTIVITY_SHAPES"
          :key="shape.value"
          type="button"
          class="dock-shape"
          draggable="true"
          :title="`拖拽${shape.label}到画布`"
          :aria-label="`拖拽${shape.label}到画布`"
          @dragstart="onShapeDragStart($event, shape.value)"
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect
              v-if="shape.value === 'rect'"
              x="3"
              y="4"
              width="10"
              height="8"
              rx="0.8"
              stroke="currentColor"
              stroke-width="1.3"
            />
            <circle
              v-else-if="shape.value === 'circle'"
              cx="8"
              cy="8"
              r="5"
              stroke="currentColor"
              stroke-width="1.3"
            />
            <path
              v-else-if="shape.value === 'diamond'"
              d="M8 2.3 13.7 8 8 13.7 2.3 8Z"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linejoin="round"
            />
            <rect
              v-else
              x="3"
              y="4"
              width="10"
              height="8"
              rx="3.2"
              stroke="currentColor"
              stroke-width="1.3"
            />
          </svg>
        </button>
      </div>

      <span class="dock-divider" />

      <button
        type="button"
        class="dock-button"
        draggable="true"
        title="拖拽 Frame 到画布"
        @dragstart="onFrameDragStart"
      >
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 5.2V3h2.2M10.8 3H13v2.2M13 10.8V13h-2.2M5.2 13H3v-2.2"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span>Frame</span>
      </button>
    </div>

    <div class="activity-hint">
      拖拽形状或 Frame 到画布 · 选中节点拖连接点连线 · 拖动节点自动对齐 · 双击改名
    </div>
  </div>
</template>

<style scoped>
.activity-canvas {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--graph-bg);
  background-image: radial-gradient(
    circle,
    color-mix(in srgb, var(--graph-link) 45%, transparent) 1px,
    transparent 1px
  );
  background-size: 22px 22px;
}

.activity-canvas :deep(.vue-flow) {
  background: transparent;
}

.activity-canvas :deep(.vue-flow__node-frame) {
  z-index: 0 !important;
  pointer-events: none;
}

.activity-canvas :deep(.vue-flow__node-frame .frame-handle),
.activity-canvas :deep(.vue-flow__node-frame .vue-flow__resize-control) {
  pointer-events: auto;
}

.activity-canvas :deep(.vue-flow__connection-path) {
  stroke: var(--accent);
  stroke-width: 1.6;
}

.align-guide {
  position: absolute;
  z-index: 1;
  background: #8b5cf6;
  opacity: 0.75;
  pointer-events: none;
}

.align-guide.vertical {
  top: 0;
  bottom: 0;
  width: 1px;
}

.align-guide.horizontal {
  right: 0;
  left: 0;
  height: 1px;
}

.edge-popover {
  position: absolute;
  z-index: 8;
  display: flex;
  width: 190px;
  flex-direction: column;
  gap: 0.3rem;
  padding: 0.35rem;
  border: 1px solid var(--border-strong);
  border-radius: 0.5rem;
  background: var(--bg-elevated);
  box-shadow: 0 10px 28px rgb(0 0 0 / 16%);
}

.edge-popover-head {
  padding: 0.1rem 0.35rem;
  color: var(--text-faint);
  font-size: 0.62rem;
}

.edge-label-row {
  display: flex;
  gap: 0.25rem;
}

.edge-label-input {
  flex: 1;
  min-width: 0;
  height: 1.8rem;
  padding: 0 0.4rem;
  border: 1px solid var(--border);
  border-radius: 0.35rem;
  outline: none;
  background: var(--surface);
  color: var(--text);
  font-size: 0.68rem;
}

.edge-label-input:focus {
  border-color: var(--accent);
}

.edge-label-save {
  height: 1.8rem;
  padding: 0 0.5rem;
  border: 1px solid var(--accent);
  border-radius: 0.35rem;
  background: var(--accent);
  color: var(--accent-text);
  font-size: 0.66rem;
  cursor: pointer;
}

.edge-type-list {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
}

.edge-type-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.4rem;
  padding: 0.32rem 0.4rem;
  border: none;
  border-radius: 0.3rem;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 0.68rem;
  text-align: left;
  cursor: pointer;
}

.edge-type-item:hover,
.edge-type-item.active {
  background: var(--surface-hover);
}

.edge-type-swatch {
  flex: none;
  width: 0.55rem;
  height: 0.55rem;
  border-radius: 999px;
}

.edge-type-label {
  flex: 1;
}

.activity-export {
  position: absolute;
  top: 0.75rem;
  right: 0.75rem;
  z-index: 5;
}

.export-button {
  height: 1.9rem;
  padding: 0 0.75rem;
  border: 1px solid var(--accent);
  border-radius: 0.45rem;
  background: var(--accent);
  color: var(--accent-text);
  font-size: 0.72rem;
  cursor: pointer;
}

.export-button:hover {
  filter: brightness(1.05);
}

.activity-dock {
  position: absolute;
  bottom: 0.85rem;
  left: 50%;
  z-index: 6;
  display: flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem;
  border: 1px solid var(--border-strong);
  border-radius: 0.7rem;
  background: color-mix(in srgb, var(--bg-elevated) 94%, transparent);
  box-shadow: 0 10px 30px rgb(0 0 0 / 14%);
  transform: translateX(-50%);
  backdrop-filter: blur(10px);
}

.shape-row {
  display: flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0.2rem;
  border-radius: 0.45rem;
  background: var(--surface);
}

.dock-shape {
  display: inline-flex;
  width: 1.9rem;
  height: 1.9rem;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 0.35rem;
  background: transparent;
  color: var(--text-muted);
  cursor: grab;
}

.dock-shape:hover {
  background: var(--surface-hover);
  color: var(--accent);
}

.dock-shape:active {
  cursor: grabbing;
}

.dock-shape svg {
  width: 1rem;
  height: 1rem;
  pointer-events: none;
}

.dock-button {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  height: 1.9rem;
  padding: 0 0.55rem;
  border: 1px solid transparent;
  border-radius: 0.4rem;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 0.7rem;
  white-space: nowrap;
  cursor: pointer;
}

.dock-button[draggable='true'] {
  cursor: grab;
}

.dock-button[draggable='true']:active {
  cursor: grabbing;
}

.dock-button:hover {
  background: var(--surface-hover);
}

.dock-button svg {
  width: 0.95rem;
  height: 0.95rem;
}

.dock-divider {
  width: 1px;
  height: 1.2rem;
  background: var(--border);
}

.activity-hint {
  position: absolute;
  bottom: 4rem;
  left: 50%;
  max-width: calc(100% - 1.5rem);
  padding: 0.2rem 0.45rem;
  overflow: hidden;
  border-radius: 0.35rem;
  background: color-mix(in srgb, var(--bg) 78%, transparent);
  color: var(--text-faint);
  font-size: 0.62rem;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
  transform: translateX(-50%);
}
</style>
