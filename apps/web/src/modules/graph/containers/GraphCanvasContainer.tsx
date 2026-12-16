import ForceGraph, { type LinkObject, type NodeObject } from 'force-graph'
import { api, APP_EVENT } from '@custom-notes/shared'
import { useEffect, useRef, useState } from 'react'
import { DocumentCardPopoverContainer } from '@/modules/doc-preview'
import { useEventsStore } from '@/modules/realtime'
import { useSettingsStore } from '@/modules/settings'
import { GraphStage } from '../components/GraphStage'
import '../graph.css'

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

function readColors(): GraphColors {
  const style = getComputedStyle(document.documentElement)
  const read = (name: string, fallback: string) =>
    style.getPropertyValue(name).trim() || fallback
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

function nodeRadius(node: GraphNode): number {
  return 2 + Math.sqrt(Math.max(0, node.degree)) * 1.5
}

export interface GraphCanvasContainerProps {
  scope?: 'global' | 'local'
  path?: string
  docId?: number
  depth?: number
  limit?: number
  tag?: string
  folder?: string
  includeUnresolved?: boolean
}

/** Container for the force-directed document graph. */
export function GraphCanvasContainer({
  scope = 'global',
  path,
  docId,
  depth = 1,
  limit = 2000,
  tag,
  folder,
  includeUnresolved = false,
}: GraphCanvasContainerProps) {
  const theme = useSettingsStore((state) => state.theme)
  const version = useEventsStore((state) => state.version)

  const containerRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<ForceGraph<GraphNode, GraphLink> | null>(null)
  const colorsRef = useRef<GraphColors>(readColors())
  const hoveredIdRef = useRef<string | number | null>(null)
  const hoveredNeighborsRef = useRef(new Set<string | number>())
  const centerNodeIdRef = useRef<string | number | null>(null)
  const nodeCountRef = useRef(0)
  const reloadTimerRef = useRef<number | undefined>(undefined)
  const initializedRef = useRef(false)
  const firstVersionRef = useRef(true)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [nodeCount, setNodeCount] = useState(0)
  const [cardOpen, setCardOpen] = useState(false)
  const [cardX, setCardX] = useState(0)
  const [cardY, setCardY] = useState(0)
  const [cardRefId, setCardRefId] = useState('')
  const [cardPath, setCardPath] = useState('')
  const [cardTitle, setCardTitle] = useState('')

  function nodeColor(node: GraphNode): string {
    const colors = colorsRef.current
    if (node.kind === 'unresolved') return colors.danger
    if (hoveredIdRef.current !== null) {
      if (
        node.id === hoveredIdRef.current ||
        hoveredNeighborsRef.current.has(node.id)
      ) {
        return colors.current
      }
      return colors.link
    }
    if (node.id === centerNodeIdRef.current) return colors.current
    if (node.tags.length > 0) return colors.tag
    return colors.node
  }

  function linkColor(link: GraphLink): string {
    const colors = colorsRef.current
    if (!link.resolved) return colors.danger
    if (hoveredIdRef.current !== null) {
      const source = endpointId(link.source)
      const target = endpointId(link.target)
      return source === hoveredIdRef.current || target === hoveredIdRef.current
        ? colors.current
        : colors.link
    }
    return colors.link
  }

  function arrowColor(link: GraphLink): string {
    const colors = colorsRef.current
    const source = endpointId(link.source)
    const target = endpointId(link.target)
    if (
      hoveredIdRef.current !== null &&
      (source === hoveredIdRef.current || target === hoveredIdRef.current)
    ) {
      return colors.current
    }
    return colors.node
  }

  function redraw() {
    const graph = graphRef.current
    if (!graph) return
    graph
      .nodeColor((node) => nodeColor(node))
      .linkColor((link) => linkColor(link))
      .linkDirectionalArrowColor((link) => arrowColor(link))
  }

  function drawNode(node: GraphNode, context: CanvasRenderingContext2D, scale: number) {
    const colors = colorsRef.current
    const x = node.x ?? 0
    const y = node.y ?? 0
    const radius = nodeRadius(node)

    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fillStyle = nodeColor(node)
    context.fill()

    if (node.id === centerNodeIdRef.current) {
      context.lineWidth = 2 / scale
      context.strokeStyle = colors.label
      context.stroke()
    }

    const showLabel =
      nodeCountRef.current <= 300 ||
      node.id === hoveredIdRef.current ||
      node.id === centerNodeIdRef.current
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
    const graph = graphRef.current
    if (!graph) return
    if (scope === 'local' && !path && docId === undefined) return

    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({
        scope,
        depth: String(depth),
        limit: String(limit),
        include_unresolved: String(includeUnresolved),
      })
      if (scope === 'local') {
        if (docId !== undefined) params.set('doc', String(docId))
        else if (path) params.set('path', path)
      }
      if (tag) params.set('tag', tag)
      if (folder) params.set('folder', folder)

      const data = await api.get<GraphResponse>(`/graph?${params.toString()}`)
      centerNodeIdRef.current = data.center ?? null
      nodeCountRef.current = data.nodes.length
      setNodeCount(data.nodes.length)
      hoveredIdRef.current = null
      hoveredNeighborsRef.current.clear()

      graph.graphData({ nodes: data.nodes, links: data.edges })
      graph.backgroundColor(colorsRef.current.bg)
      setCardOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载图谱失败')
      graph.graphData({ nodes: [], links: [] })
      nodeCountRef.current = 0
      setNodeCount(0)
    } finally {
      setLoading(false)
    }
  }

  function resize() {
    const graph = graphRef.current
    const container = containerRef.current
    if (!graph || !container) return
    const width = container.clientWidth
    const height = container.clientHeight
    if (width > 0 && height > 0) graph.width(width).height(height)
  }

  function scheduleReload() {
    window.clearTimeout(reloadTimerRef.current)
    reloadTimerRef.current = window.setTimeout(() => {
      void load()
    }, 250)
  }

  function onThemeApplied() {
    colorsRef.current = readColors()
    const graph = graphRef.current
    if (graph) {
      graph.backgroundColor(colorsRef.current.bg)
      redraw()
    }
  }

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const instance = new ForceGraph<GraphNode, GraphLink>(container)
    graphRef.current = instance

    instance
      .backgroundColor(colorsRef.current.bg)
      .nodeVal((node) => 1 + node.degree)
      .nodeLabel((node) => `${node.title}${node.path ? `\n${node.path}` : ''}`)
      .nodeColor((node) => nodeColor(node))
      .linkColor((link) => linkColor(link))
      .linkWidth((link) => Math.min(4, 0.5 + Math.log2(link.weight + 1)))
      .linkDirectionalArrowLength(4)
      .linkDirectionalArrowRelPos(1)
      .linkDirectionalArrowColor((link) => arrowColor(link))
      .nodeCanvasObject((node, context, scale) => drawNode(node, context, scale))
      .nodePointerAreaPaint((node, color, context) => paintPointer(node, color, context))
      .onNodeHover((node) => {
        hoveredIdRef.current = node ? node.id : null
        hoveredNeighborsRef.current.clear()
        if (node) {
          for (const link of instance.graphData().links) {
            const source = endpointId(link.source)
            const target = endpointId(link.target)
            if (source === node.id) hoveredNeighborsRef.current.add(target)
            else if (target === node.id) hoveredNeighborsRef.current.add(source)
          }
        }
        redraw()
      })
      .onNodeClick((node, event) => {
        if (node.kind !== 'doc') return
        setCardRefId(node.note_id ?? '')
        setCardPath(node.path)
        setCardTitle(node.title)
        setCardX(event.clientX)
        setCardY(event.clientY)
        setCardOpen(true)
      })
      .onBackgroundClick(() => {
        hoveredIdRef.current = null
        hoveredNeighborsRef.current.clear()
        setCardOpen(false)
        redraw()
      })
      .enableNodeDrag(true)
      .cooldownTicks(100)

    const observer = new ResizeObserver(() => resize())
    observer.observe(container)
    window.addEventListener(APP_EVENT.themeApplied, onThemeApplied)
    resize()
    initializedRef.current = true

    return () => {
      window.clearTimeout(reloadTimerRef.current)
      window.removeEventListener(APP_EVENT.themeApplied, onThemeApplied)
      observer.disconnect()
      instance._destructor()
      graphRef.current = null
    }
    // Functions/state read refs so the graph instance is created once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!initializedRef.current) return
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, path, docId, depth, limit, tag, folder, includeUnresolved])

  useEffect(() => {
    onThemeApplied()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme])

  useEffect(() => {
    if (firstVersionRef.current) {
      firstVersionRef.current = false
      return
    }
    scheduleReload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])

  return (
    <GraphStage
      containerRef={containerRef}
      error={error}
      loading={loading}
      nodeCount={nodeCount}
      cardSlot={
        <DocumentCardPopoverContainer
          open={cardOpen}
          x={cardX}
          y={cardY}
          refId={cardRefId}
          path={cardPath}
          title={cardTitle}
          onClose={() => setCardOpen(false)}
        />
      }
    />
  )
}
