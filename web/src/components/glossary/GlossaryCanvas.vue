<script setup lang="ts">
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'

import {
  MarkerType,
  VueFlow,
  useVueFlow,
  type Connection,
  type DefaultEdgeOptions,
  type Edge,
  type GraphNode,
  type Node,
  type NodeDragEvent,
} from '@vue-flow/core'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { glossaryConfig } from '@/editor/glossary/config'
import { notice } from '@/composables/notice'
import { useGlossaryStore, type GlossaryEdge, type GlossaryNode } from '@/stores/glossary'

import GlossaryTermNode from './GlossaryTermNode.vue'

const emit = defineEmits<{ generate: [] }>()

const TERM_MIME = 'application/x-custom-notes-term'

const store = useGlossaryStore()
const {
  screenToFlowCoordinate,
  flowToScreenCoordinate,
  getNodes,
  addSelectedNodes,
  removeSelectedElements,
  fitView,
  viewport,
} = useVueFlow()

const container = ref<HTMLDivElement | null>(null)
const guideX = ref<number | null>(null)
const guideY = ref<number | null>(null)
const dragging = ref(false)
const SNAP_THRESHOLD = glossaryConfig.snapThreshold
let draggingId: string | null = null
let snapPosition: { x: number | null; y: number | null } = {
  x: null,
  y: null,
}

const nodes = computed<Node[]>({
  get: () => store.nodes as unknown as Node[],
  set: (value) => {
    store.nodes = value as unknown as GlossaryNode[]
  },
})
const edges = computed<Edge[]>({
  get: () => store.edges as unknown as Edge[],
  set: (value) => {
    store.edges = value as unknown as GlossaryEdge[]
  },
})

let edgeSequence = 0

const defaultEdgeOptions: DefaultEdgeOptions = {
  type: 'default',
  markerEnd: {
    type: MarkerType.ArrowClosed,
    color: 'var(--graph-link)',
  },
  style: {
    stroke: 'var(--graph-link)',
    strokeWidth: 1.5,
  },
}

function isValidConnection(connection: Connection) {
  return connection.source !== connection.target
}

function onDragOver(event: DragEvent) {
  if (!(event.dataTransfer?.types ?? []).includes(TERM_MIME)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}

function onDrop(event: DragEvent) {
  const key = event.dataTransfer?.getData(TERM_MIME)
  if (!key) return
  event.preventDefault()
  const position = screenToFlowCoordinate({
    x: event.clientX,
    y: event.clientY,
  })
  const result = store.addNode(key, position)
  if (result === 'limit') {
    notice.error(`画布最多 ${store.maxNodes} 个节点。`)
  } else if (result === 'missing') {
    notice.error('术语已失效，请重新拖入文件。')
  }
}

function onConnect(connection: Connection) {
  if (!connection.source || !connection.target) return
  if (connection.source === connection.target) return
  edgeSequence += 1
  store.edges.push({
    id: `glossary-edge-${edgeSequence}`,
    source: connection.source,
    target: connection.target,
  })
}

function nodeBox(node: GraphNode) {
  return {
    x: node.position.x,
    y: node.position.y,
    w: node.dimensions?.width || 180,
    h: node.dimensions?.height || 50,
  }
}

function setNodeSnapOffset(nodeId: string, dx: number, dy: number) {
  const element = container.value?.querySelector<HTMLElement>(
    `.vue-flow__node[data-id="${nodeId}"]`,
  )
  if (!element) return
  element.style.setProperty('--snap-dx', `${dx}px`)
  element.style.setProperty('--snap-dy', `${dy}px`)
}

function onNodeDragStart(event: NodeDragEvent) {
  dragging.value = true
  draggingId = event.node.id
  snapPosition = { x: null, y: null }
  guideX.value = null
  guideY.value = null
  setNodeSnapOffset(event.node.id, 0, 0)
}

function onNodeDrag(event: NodeDragEvent) {
  const box = nodeBox(event.node)
  const threshold = SNAP_THRESHOLD / (viewport.value?.zoom || 1)
  let bestX: { diff: number; line: number } | null = null
  let bestY: { diff: number; line: number } | null = null

  for (const other of getNodes.value) {
    if (other.id === event.node.id) continue
    const target = nodeBox(other)
    const targetX = [target.x, target.x + target.w / 2, target.x + target.w]
    const targetY = [target.y, target.y + target.h / 2, target.y + target.h]
    const sourceX = [box.x, box.x + box.w / 2, box.x + box.w]
    const sourceY = [box.y, box.y + box.h / 2, box.y + box.h]

    for (const source of sourceX) {
      for (const line of targetX) {
        const diff = line - source
        if (Math.abs(diff) > threshold) continue
        if (!bestX || Math.abs(diff) < Math.abs(bestX.diff)) {
          bestX = { diff, line }
        }
      }
    }
    for (const source of sourceY) {
      for (const line of targetY) {
        const diff = line - source
        if (Math.abs(diff) > threshold) continue
        if (!bestY || Math.abs(diff) < Math.abs(bestY.diff)) {
          bestY = { diff, line }
        }
      }
    }
  }

  snapPosition = {
    x: bestX ? box.x + bestX.diff : null,
    y: bestY ? box.y + bestY.diff : null,
  }

  const rect = container.value?.getBoundingClientRect()
  guideX.value =
    bestX && rect
      ? flowToScreenCoordinate({ x: bestX.line, y: 0 }).x - rect.left
      : null
  guideY.value =
    bestY && rect
      ? flowToScreenCoordinate({ x: 0, y: bestY.line }).y - rect.top
      : null

  // Move only the card visually while dragging; the node model is snapped on
  // release so Vue Flow's drag bookkeeping stays intact.
  setNodeSnapOffset(event.node.id, bestX?.diff ?? 0, bestY?.diff ?? 0)
}

function onNodeDragStop() {
  dragging.value = false
  if (draggingId) {
    setNodeSnapOffset(draggingId, 0, 0)
    const target = store.nodes.find((node) => node.id === draggingId)
    if (target && (snapPosition.x !== null || snapPosition.y !== null)) {
      target.position = {
        x: snapPosition.x ?? target.position.x,
        y: snapPosition.y ?? target.position.y,
      }
    }
  }
  draggingId = null
  snapPosition = { x: null, y: null }
  guideX.value = null
  guideY.value = null
}

function isEditableTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

function onKeydown(event: KeyboardEvent) {
  if (isEditableTarget(event.target)) return
  const mod = event.ctrlKey || event.metaKey
  if (mod && event.key.toLowerCase() === 'a') {
    event.preventDefault()
    addSelectedNodes(getNodes.value)
    return
  }
  if (event.key === 'Escape') {
    removeSelectedElements()
    return
  }
  if (mod && event.key === '0') {
    event.preventDefault()
    void fitView({ padding: 0.2, duration: 200 })
    return
  }
  if (mod && event.key === 'Enter') {
    event.preventDefault()
    emit('generate')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div
    ref="container"
    class="glossary-canvas"
    :class="{ dragging }"
    @dragover="onDragOver"
    @drop="onDrop"
  >
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      :only-render-visible-elements="true"
      :min-zoom="0.2"
      :max-zoom="2"
      :delete-key-code="['Backspace', 'Delete']"
      :default-edge-options="defaultEdgeOptions"
      :is-valid-connection="isValidConnection"
      @connect="onConnect"
      @node-drag-start="onNodeDragStart"
      @node-drag="onNodeDrag"
      @node-drag-stop="onNodeDragStop"
    >
      <template #node-term="nodeProps">
        <GlossaryTermNode v-bind="nodeProps" />
      </template>
    </VueFlow>

    <div class="canvas-toolbar">
      <button
        type="button"
        class="generate-button"
        :disabled="!nodes.length"
        @click="emit('generate')"
      >
        生成术语段
      </button>
    </div>

    <div v-if="!nodes.length" class="canvas-empty">
      把左侧术语卡片拖到这里，再连成一条或多条链。
    </div>

    <div
      v-if="guideX !== null"
      class="align-guide vertical"
      :style="{ left: `${guideX}px` }"
    />
    <div
      v-if="guideY !== null"
      class="align-guide horizontal"
      :style="{ top: `${guideY}px` }"
    />

    <div class="canvas-hint">
      Delete/Backspace 删除 · Ctrl/Cmd+A 全选 · Esc 取消 · Ctrl/Cmd+0 适配 ·
      Ctrl/Cmd+Enter 生成
    </div>
  </div>
</template>

<style scoped>
.glossary-canvas {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background-color: var(--graph-bg);
  background-image: radial-gradient(
    circle,
    color-mix(in srgb, var(--graph-link) 55%, transparent) 1px,
    transparent 1px
  );
  background-size: 22px 22px;
}

.glossary-canvas :deep(.vue-flow) {
  background: transparent;
}

.glossary-canvas :deep(.vue-flow__node) {
  transition: transform 0.22s ease;
}

.glossary-canvas.dragging :deep(.vue-flow__node) {
  transition: none;
}

.glossary-canvas :deep(.vue-flow__edge-path) {
  stroke: var(--graph-link);
}

.glossary-canvas :deep(.vue-flow__edge.selected .vue-flow__edge-path) {
  stroke: var(--accent) !important;
  stroke-width: 2.5 !important;
}

.glossary-canvas :deep(.vue-flow__edge:hover .vue-flow__edge-path) {
  stroke: var(--accent-hover) !important;
}

.glossary-canvas :deep(.vue-flow__connection-path) {
  stroke: var(--accent);
}

.canvas-toolbar {
  position: absolute;
  top: 0.75rem;
  right: 0.75rem;
  z-index: 2;
}

.generate-button {
  padding: 0.4rem 0.75rem;
  border: 1px solid var(--accent);
  border-radius: 0.45rem;
  background: var(--accent);
  color: var(--accent-text);
  font-size: 0.75rem;
}

.generate-button:hover:not(:disabled) {
  border-color: var(--accent-hover);
  background: var(--accent-hover);
}

.generate-button:disabled {
  opacity: 0.45;
  cursor: default;
}

.canvas-empty {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  padding: 0.6rem 0.9rem;
  border: 1px dashed var(--border-strong);
  border-radius: 0.6rem;
  color: var(--text-faint);
  font-size: 0.72rem;
  pointer-events: none;
}

.align-guide {
  position: absolute;
  z-index: 3;
  background: var(--accent);
  opacity: 0.7;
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

.canvas-hint {
  position: absolute;
  bottom: 0.6rem;
  left: 0.75rem;
  z-index: 2;
  padding: 0.2rem 0.45rem;
  border-radius: 0.35rem;
  background: color-mix(in srgb, var(--bg) 78%, transparent);
  color: var(--text-faint);
  font-size: 0.62rem;
  pointer-events: none;
}

</style>
