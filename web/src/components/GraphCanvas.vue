<script setup lang="ts">
import ForceGraph, { type LinkObject, type NodeObject } from 'force-graph'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { api } from '@/api/client'
import DocumentCardPopover from '@/components/DocumentCardPopover.vue'
import { useEventsStore } from '@/stores/events'
import { useSettingsStore } from '@/stores/settings'

interface GraphNode extends NodeObject {
  id: number | string
  title: string
  path: string
  note_id?: string | null
  tags: string[]
  degree: number
  kind: 'doc' | 'unresolved'
}

interface GraphLink extends LinkObject<GraphNode> {
  source: number | string | GraphNode
  target: number | string | GraphNode
  kind: string
  weight: number
  resolved: boolean
  anchor?: string | null
}

interface GraphResponse {
  scope: 'global' | 'local'
  center?: number
  nodes: GraphNode[]
  edges: GraphLink[]
  truncated: boolean
  stats: {
    node_count: number
    edge_count: number
    total_matching: number
  }
}

interface GraphColors {
  bg: string
  node: string
  current: string
  tag: string
  link: string
  label: string
  danger: string
}

const props = withDefaults(
  defineProps<{
    scope?: 'global' | 'local'
    path?: string
    docId?: number
    depth?: number
    limit?: number
    tag?: string
    folder?: string
    includeUnresolved?: boolean
  }>(),
  {
    scope: 'global',
    path: undefined,
    docId: undefined,
    depth: 1,
    limit: 2000,
    tag: undefined,
    folder: undefined,
    includeUnresolved: false,
  },
)

const settings = useSettingsStore()
const events = useEventsStore()

const container = ref<HTMLDivElement | null>(null)
const loading = ref(false)
const error = ref('')
const nodeCount = ref(0)
const centerNodeId = ref<string | number | null>(null)
const cardOpen = ref(false)
const cardX = ref(0)
const cardY = ref(0)
const cardRefId = ref('')
const cardPath = ref('')
const cardTitle = ref('')

let graph: ForceGraph<GraphNode, GraphLink> | null = null
let resizeObserver: ResizeObserver | null = null
let hoveredId: string | number | null = null
let hoveredNeighbors = new Set<string | number>()
let reloadTimer: number | undefined

let colors = readColors()

function readColors(): GraphColors {
  const style = getComputedStyle(document.documentElement)
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    bg: read('--graph-bg', '#ffffff'),
    node: read('--graph-node', '#8c959f'),
    current: read('--graph-node-current', '#2563eb'),
    tag: read('--graph-node-tag', '#8250df'),
    link: read('--graph-link', '#d0d7de'),
    label: read('--graph-label', '#1f2328'),
    danger: read('--danger', '#cf222e'),
  }
}

function endpointId(value: GraphLink['source']): string | number {
  return typeof value === 'object' && value !== null ? (value as GraphNode).id : value
}

function nodeColor(node: GraphNode): string {
  if (node.kind === 'unresolved') return colors.danger
  if (hoveredId !== null) {
    if (node.id === hoveredId || hoveredNeighbors.has(node.id)) return colors.current
    return colors.link
  }
  if (node.id === centerNodeId.value) return colors.current
  if (node.tags.length > 0) return colors.tag
  return colors.node
}

function linkColor(link: GraphLink): string {
  if (!link.resolved) return colors.danger
  if (hoveredId !== null) {
    const source = endpointId(link.source)
    const target = endpointId(link.target)
    return source === hoveredId || target === hoveredId ? colors.current : colors.link
  }
  return colors.link
}

function nodeRadius(node: GraphNode): number {
  return 2 + Math.sqrt(Math.max(0, node.degree)) * 1.5
}

function redraw() {
  if (!graph) return
  graph
    .nodeColor((node) => nodeColor(node))
    .linkColor((link) => linkColor(link))
    .linkDirectionalArrowColor((link) => {
      const source = endpointId(link.source)
      const target = endpointId(link.target)
      if (hoveredId !== null && (source === hoveredId || target === hoveredId)) {
        return colors.current
      }
      return colors.node
    })
}

function drawNode(node: GraphNode, context: CanvasRenderingContext2D, scale: number) {
  const x = node.x ?? 0
  const y = node.y ?? 0
  const radius = nodeRadius(node)

  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
  context.fillStyle = nodeColor(node)
  context.fill()

  if (node.id === centerNodeId.value) {
    context.lineWidth = 2 / scale
    context.strokeStyle = colors.label
    context.stroke()
  }

  const showLabel =
    nodeCount.value <= 300 || node.id === hoveredId || node.id === centerNodeId.value
  if (showLabel) {
    const fontSize = Math.max(10 / scale, 2)
    context.font = `${fontSize}px system-ui, sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'top'
    context.fillStyle = colors.label
    context.fillText(node.title, x, y + radius + 2 / scale)
  }
}

function paintPointer(
  node: GraphNode,
  color: string,
  context: CanvasRenderingContext2D,
) {
  context.fillStyle = color
  context.beginPath()
  context.arc(node.x ?? 0, node.y ?? 0, nodeRadius(node) + 4, 0, Math.PI * 2)
  context.fill()
}

async function load() {
  if (!graph) return
  if (props.scope === 'local' && !props.path && props.docId === undefined) {
    return
  }

  loading.value = true
  error.value = ''
  try {
    const params = new URLSearchParams({
      scope: props.scope,
      depth: String(props.depth),
      limit: String(props.limit),
      include_unresolved: String(props.includeUnresolved),
    })

    if (props.scope === 'local') {
      if (props.docId !== undefined) {
        params.set('doc', String(props.docId))
      } else if (props.path) {
        params.set('path', props.path)
      }
    }
    if (props.tag) params.set('tag', props.tag)
    if (props.folder) params.set('folder', props.folder)

    const data = await api.get<GraphResponse>(`/graph?${params.toString()}`)
    centerNodeId.value = data.center ?? null
    nodeCount.value = data.nodes.length
    hoveredId = null
    hoveredNeighbors.clear()

    graph.graphData({ nodes: data.nodes, links: data.edges })
    graph.backgroundColor(colors.bg)
    cardOpen.value = false
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载图谱失败'
    graph.graphData({ nodes: [], links: [] })
    nodeCount.value = 0
  } finally {
    loading.value = false
  }
}

function resize() {
  if (!graph || !container.value) return
  const width = container.value.clientWidth
  const height = container.value.clientHeight
  if (width > 0 && height > 0) {
    graph.width(width).height(height)
  }
}

function scheduleReload() {
  window.clearTimeout(reloadTimer)
  reloadTimer = window.setTimeout(() => {
    void load()
  }, 250)
}

function onThemeApplied() {
  colors = readColors()
  if (graph) {
    graph.backgroundColor(colors.bg)
    redraw()
  }
}

onMounted(() => {
  if (!container.value) return

  const instance = new ForceGraph<GraphNode, GraphLink>(container.value)
  graph = instance

  instance
    .backgroundColor(colors.bg)
    .nodeVal((node) => 1 + node.degree)
    .nodeLabel((node) => `${node.title}${node.path ? `\n${node.path}` : ''}`)
    .nodeColor((node) => nodeColor(node))
    .linkColor((link) => linkColor(link))
    .linkWidth((link) => Math.min(4, 0.5 + Math.log2(link.weight + 1)))
    .linkDirectionalArrowLength(4)
    .linkDirectionalArrowRelPos(1)
    .linkDirectionalArrowColor((link) => {
      const source = endpointId(link.source)
      const target = endpointId(link.target)
      if (hoveredId !== null && (source === hoveredId || target === hoveredId)) {
        return colors.current
      }
      return colors.node
    })
    .nodeCanvasObject((node, context, scale) => drawNode(node, context, scale))
    .nodePointerAreaPaint((node, color, context) => paintPointer(node, color, context))
    .onNodeHover((node) => {
      hoveredId = node ? node.id : null
      hoveredNeighbors.clear()
      if (node) {
        for (const link of instance.graphData().links) {
          const source = endpointId(link.source)
          const target = endpointId(link.target)
          if (source === node.id) hoveredNeighbors.add(target)
          else if (target === node.id) hoveredNeighbors.add(source)
        }
      }
      redraw()
    })
    .onNodeClick((node, event) => {
      if (node.kind !== 'doc') return
      cardRefId.value = node.note_id ?? ''
      cardPath.value = node.path
      cardTitle.value = node.title
      cardX.value = event.clientX
      cardY.value = event.clientY
      cardOpen.value = true
    })
    .onBackgroundClick(() => {
      hoveredId = null
      hoveredNeighbors.clear()
      cardOpen.value = false
      redraw()
    })
    .enableNodeDrag(true)
    .cooldownTicks(100)

  resizeObserver = new ResizeObserver(() => resize())
  resizeObserver.observe(container.value)
  window.addEventListener('custom-notes:theme-applied', onThemeApplied)
  resize()
  void load()
})

watch(
  () => [props.scope, props.path, props.docId, props.depth, props.limit, props.tag, props.folder],
  () => {
    void load()
  },
)

watch(
  () => settings.theme,
  () => {
    colors = readColors()
    if (graph) {
      graph.backgroundColor(colors.bg)
      redraw()
    }
  },
)

watch(
  () => events.version,
  () => {
    scheduleReload()
  },
)

onBeforeUnmount(() => {
  window.clearTimeout(reloadTimer)
  window.removeEventListener('custom-notes:theme-applied', onThemeApplied)
  resizeObserver?.disconnect()
  resizeObserver = null
  graph?._destructor()
  graph = null
})
</script>

<template>
  <div class="graph-stage">
    <div ref="container" class="graph-canvas" />
    <DocumentCardPopover
      :open="cardOpen"
      :x="cardX"
      :y="cardY"
      :ref-id="cardRefId"
      :path="cardPath"
      :title="cardTitle"
      @close="cardOpen = false"
    />
    <p v-if="error" class="graph-overlay graph-error">{{ error }}</p>
    <p v-else-if="loading && nodeCount === 0" class="graph-overlay">加载中…</p>
    <p v-else-if="nodeCount === 0" class="graph-overlay">暂无关系数据</p>
  </div>
</template>

<style scoped>
.graph-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: var(--graph-bg);
}

.graph-canvas {
  position: absolute;
  inset: 0;
}

.graph-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 1rem;
  color: var(--text-muted);
  text-align: center;
  pointer-events: none;
}

.graph-error {
  color: var(--danger);
}
</style>
