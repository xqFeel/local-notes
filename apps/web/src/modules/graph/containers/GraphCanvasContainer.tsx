import ForceGraph from 'force-graph'
import { api, APP_EVENT, docPathToUrl } from '@local-notes/shared'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useEventsStore } from '@/modules/realtime'
import { useSettingsStore } from '@/modules/settings'
import { GraphHoverCard, GraphStage, type GraphHoverInfo } from '../components/GraphStage'
import {
  buildAdjacency,
  computeClusterLayout,
  computeRadialLayout,
  endpointId,
  groupColorMap,
  neighborIdSet,
  nodeGroup,
  nodeRadius,
  readGraphColors,
  seedForceLayout,
  withAlpha,
  type ClusterCenter,
  type GraphColors,
  type GraphGroup,
  type GraphLayout,
  type GraphLink,
  type GraphNeighbor,
  type GraphNode,
  type GraphResponse,
  type RawGraphLink,
} from '../model'
import '../graph.css'

interface TreeApiNode {
  name: string
  path: string
  type: 'dir' | 'file'
  children?: TreeApiNode[]
}

function collectFolders(nodes: TreeApiNode[]): string[] {
  const result: string[] = []
  const walk = (list: TreeApiNode[]) => {
    for (const node of list) {
      if (node.type !== 'dir') continue
      result.push(node.path)
      if (node.children?.length) walk(node.children)
    }
  }
  walk(nodes)
  return result.sort((left, right) => left.localeCompare(right, 'zh-CN'))
}

function roundRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2)
  context.beginPath()
  context.moveTo(x + r, y)
  context.arcTo(x + width, y, x + width, y + height, r)
  context.arcTo(x + width, y + height, x, y + height, r)
  context.arcTo(x, y + height, x, y, r)
  context.arcTo(x, y, x + width, y, r)
  context.closePath()
}

interface LabelRect {
  x: number
  y: number
  w: number
  h: number
}

interface LabelGrid {
  cell: number
  buckets: Map<string, LabelRect[]>
}

interface ViewportBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

interface LabelMetrics {
  label: string
  widthPx: number
}

const LABEL_FONT =
  'system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
const LABEL_MAX_WIDTH_PX = 168
const LABEL_METRICS_MAX = 4096
const labelMetricsCache = new Map<string, LabelMetrics>()
let labelMeasureContext: CanvasRenderingContext2D | null | undefined

function getLabelMeasureContext(): CanvasRenderingContext2D | null {
  if (labelMeasureContext !== undefined) return labelMeasureContext
  if (typeof document === 'undefined') {
    labelMeasureContext = null
    return null
  }
  labelMeasureContext = document.createElement('canvas').getContext('2d')
  return labelMeasureContext
}

function getLabelMetrics(text: string, selected: boolean): LabelMetrics {
  const weight = selected ? 600 : 500
  const px = selected ? 12 : 11
  const key = `${weight}:${px}:${text}`
  const cached = labelMetricsCache.get(key)
  if (cached) {
    labelMetricsCache.delete(key)
    labelMetricsCache.set(key, cached)
    return cached
  }
  const context = getLabelMeasureContext()
  let result: LabelMetrics
  if (!context) {
    const chars = Array.from(text)
    const label = chars.length > 18 ? `${chars.slice(0, 18).join('')}…` : text
    result = { label, widthPx: Array.from(label).length * px }
  } else {
    context.font = `${weight} ${px}px ${LABEL_FONT}`
    const chars = Array.from(text)
    let label = text
    if (context.measureText(label).width > LABEL_MAX_WIDTH_PX && chars.length > 1) {
      let low = 1
      let high = chars.length
      while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        if (context.measureText(`${chars.slice(0, mid).join('')}…`).width <= LABEL_MAX_WIDTH_PX) {
          low = mid
        } else {
          high = mid - 1
        }
      }
      label = `${chars.slice(0, low).join('')}…`
    }
    result = { label, widthPx: context.measureText(label).width }
  }
  if (labelMetricsCache.size >= LABEL_METRICS_MAX) {
    const oldest = labelMetricsCache.keys().next().value
    if (oldest !== undefined) labelMetricsCache.delete(oldest)
  }
  labelMetricsCache.set(key, result)
  return result
}

function overlapsLabelGrid(rect: LabelRect, grid: LabelGrid, gap: number): boolean {
  const { cell, buckets } = grid
  const minX = Math.floor((rect.x - gap) / cell)
  const maxX = Math.floor((rect.x + rect.w + gap) / cell)
  const minY = Math.floor((rect.y - gap) / cell)
  const maxY = Math.floor((rect.y + rect.h + gap) / cell)
  for (let cx = minX; cx <= maxX; cx += 1) {
    for (let cy = minY; cy <= maxY; cy += 1) {
      const list = buckets.get(`${cx}:${cy}`)
      if (!list) continue
      for (const item of list) {
        if (
          rect.x < item.x + item.w + gap &&
          rect.x + rect.w + gap > item.x &&
          rect.y < item.y + item.h + gap &&
          rect.y + rect.h + gap > item.y
        ) {
          return true
        }
      }
    }
  }
  return false
}

function addLabelToGrid(rect: LabelRect, grid: LabelGrid): void {
  const minX = Math.floor(rect.x / grid.cell)
  const maxX = Math.floor((rect.x + rect.w) / grid.cell)
  const minY = Math.floor(rect.y / grid.cell)
  const maxY = Math.floor((rect.y + rect.h) / grid.cell)
  for (let cx = minX; cx <= maxX; cx += 1) {
    for (let cy = minY; cy <= maxY; cy += 1) {
      const key = `${cx}:${cy}`
      const list = grid.buckets.get(key)
      if (list) list.push(rect)
      else grid.buckets.set(key, [rect])
    }
  }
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

/** Force-directed document graph with filters, layouts, inspector and tuned canvas rendering. */
export function GraphCanvasContainer({
  scope = 'global',
  path,
  docId,
  depth = 1,
  limit = 2000,
  tag: tagProp,
  folder: folderProp,
  includeUnresolved = false,
}: GraphCanvasContainerProps) {
  const theme = useSettingsStore((state) => state.theme)
  const version = useEventsStore((state) => state.version)
  const navigate = useNavigate()

  const containerRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<ForceGraph<GraphNode, GraphLink> | null>(null)
  const [initialColors] = useState<GraphColors>(() => readGraphColors(null))
  const colorsRef = useRef<GraphColors>(initialColors)

  const apiNodesRef = useRef<GraphNode[]>([])
  const rawEdgesRef = useRef<RawGraphLink[]>([])
  const workNodesRef = useRef<GraphNode[]>([])
  const workNodesByIdRef = useRef<Map<string | number, GraphNode>>(new Map())
  const nodesByIdRef = useRef<Map<string | number, GraphNode>>(new Map())
  const adjacencyRef = useRef<Map<string | number, GraphNeighbor[]>>(new Map())
  const groupColorsRef = useRef<Map<string, string>>(new Map())
  const clusterCentersRef = useRef<ClusterCenter[]>([])
  const labelGridRef = useRef<LabelGrid>({ cell: 64, buckets: new Map() })
  const viewportRef = useRef<ViewportBounds | null>(null)
  const nodeCountRef = useRef(0)
  const centerIdRef = useRef<string | number | null>(null)
  const selectedIdRef = useRef<string | number | null>(null)
  const hoveredIdRef = useRef<string | number | null>(null)
  const focusIdsRef = useRef<Set<string | number>>(new Set())
  const matchingIdsRef = useRef<Set<string | number>>(new Set())
  const searchIndexRef = useRef<
    Array<{ node: GraphNode; title: string; path: string }>
  >([])
  const localQueryRef = useRef('')
  const layoutRef = useRef<GraphLayout>('force')
  const fitOnStopRef = useRef(false)
  const requestTokenRef = useRef(0)
  const initializedRef = useRef(false)
  const firstVersionRef = useRef(true)
  const reloadTimerRef = useRef<number | undefined>(undefined)
  const lastClickRef = useRef<{ id: string | number; time: number } | null>(null)
  const pointerRef = useRef({ x: 0, y: 0 })
  const hoverFrameRef = useRef<number | undefined>(undefined)
  const pendingHoverRef = useRef<{ node: GraphNode; x: number; y: number } | null>(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [nodes, setNodes] = useState<GraphNode[]>([])
  const [stats, setStats] = useState({
    nodeCount: 0,
    edgeCount: 0,
    totalMatching: 0,
    truncated: false,
  })
  const [centerId, setCenterId] = useState<string | number | null>(null)
  const [selectedId, setSelectedId] = useState<string | number | null>(null)
  const [hoverInfo, setHoverInfo] = useState<GraphHoverInfo | null>(null)
  const [groups, setGroups] = useState<GraphGroup[]>([])
  const [layout, setLayout] = useState<GraphLayout>('force')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [tag, setTag] = useState(tagProp ?? '')
  const [folder, setFolder] = useState(folderProp ?? '')
  const [showUnresolved, setShowUnresolved] = useState(includeUnresolved)
  const [tags, setTags] = useState<Array<{ name: string; count: number }>>([])
  const [folders, setFolders] = useState<string[]>([])
  const [localMatchCount, setLocalMatchCount] = useState<number | null>(null)

  useEffect(() => {
    setTag(tagProp ?? '')
  }, [tagProp])

  useEffect(() => {
    setFolder(folderProp ?? '')
  }, [folderProp])

  useEffect(() => {
    setShowUnresolved(includeUnresolved)
  }, [includeUnresolved])

  useEffect(() => {
    if (scope === 'local') return
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 240)
    return () => window.clearTimeout(timer)
  }, [query, scope])

  const selectedNode = useMemo(
    () => (selectedId === null ? null : nodes.find((node) => node.id === selectedId) ?? null),
    [nodes, selectedId],
  )

  const neighbors = useMemo<GraphNeighbor[]>(() => {
    if (selectedId === null) return []
    return adjacencyRef.current.get(selectedId) ?? []
    // adjacencyRef is rebuilt together with nodes, so nodes invalidates the cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, nodes])

  const selectedGroup = useMemo(() => {
    if (!selectedNode) return null
    const name = nodeGroup(selectedNode)
    const color = groups.find((group) => group.name === name)?.color ?? colorsRef.current.node
    return { name, color }
  }, [selectedNode, groups])

  const globalSearch = scope === 'global' ? debouncedQuery : ''
  const filtersActive =
    query.trim() !== '' ||
    (scope === 'global' && (tag !== '' || folder !== '')) ||
    showUnresolved

  function focusNodeId(): string | number | null {
    return hoveredIdRef.current ?? selectedIdRef.current
  }

  function isInViewport(x: number, y: number, margin: number): boolean {
    const bounds = viewportRef.current
    if (!bounds) return true
    return (
      x >= bounds.minX - margin &&
      x <= bounds.maxX + margin &&
      y >= bounds.minY - margin &&
      y <= bounds.maxY + margin
    )
  }

  function updateFocusState(): void {
    const focus = focusNodeId()
    focusIdsRef.current =
      focus === null ? new Set() : neighborIdSet(adjacencyRef.current, focus)
  }

  function isDimmed(id: string | number): boolean {
    if (focusNodeId() !== null) return !focusIdsRef.current.has(id)
    if (localQueryRef.current) return !matchingIdsRef.current.has(id)
    return false
  }

  function isLinkHighlighted(link: GraphLink): boolean {
    const focus = focusNodeId()
    if (focus === null) return false
    const source = endpointId(link.source)
    const target = endpointId(link.target)
    return source === focus || target === focus
  }

  function nodeBaseColor(node: GraphNode): string {
    if (node.kind === 'unresolved') return colorsRef.current.danger
    return node.__color ?? colorsRef.current.node
  }

  function linkColor(link: GraphLink): string {
    const colors = colorsRef.current
    const base = link.resolved ? colors.link : colors.danger
    if (focusNodeId() !== null) {
      return isLinkHighlighted(link)
        ? withAlpha(colors.accent, 0.82)
        : withAlpha(base, 0.1)
    }
    if (localQueryRef.current) {
      const source = endpointId(link.source)
      const target = endpointId(link.target)
      if (!matchingIdsRef.current.has(source) && !matchingIdsRef.current.has(target)) {
        return withAlpha(base, 0.08)
      }
    }
    return withAlpha(base, link.resolved ? 0.5 : 0.68)
  }

  function linkWidth(link: GraphLink): number {
    if (isLinkHighlighted(link)) return 1.8
    if (focusNodeId() !== null) return 0.6
    return link.__baseWidth ?? Math.min(1.5, 0.7 + Math.log2(link.weight + 1) * 0.22)
  }

  function linkArrowLength(link: GraphLink): number {
    return isLinkHighlighted(link) ? 4.5 : 0
  }

  function shouldDrawNodeLabel(node: GraphNode, scale: number): boolean {
    if (node.id === centerIdRef.current) return true
    if (layoutRef.current === 'cluster') return scale >= 1.25
    if (layoutRef.current === 'radial') {
      return scale >= 1.35 || node.degree >= 26 || nodeCountRef.current <= 24
    }
    return scale >= 0.95 || node.degree >= 12 || nodeCountRef.current <= 35
  }

  function drawNodeLabel(
    context: CanvasRenderingContext2D,
    node: GraphNode,
    scale: number,
    colors: GraphColors,
    options: { selected: boolean; force: boolean },
  ): void {
    const x = node.x ?? 0
    const y = node.y ?? 0
    const radius = nodeRadius(node)
    if (!isInViewport(x, y, radius + 40 / scale)) return
    const fontSize = (options.selected ? 12 : 11) / scale
    context.font = `${options.selected ? 600 : 500} ${fontSize}px ${LABEL_FONT}`
    const metrics = getLabelMetrics(node.title || '未命名文档', options.selected)
    const label = metrics.label
    const textWidth = metrics.widthPx / scale
    const padX = 5 / scale
    const padY = 3 / scale
    const width = textWidth + padX * 2
    const height = fontSize + padY * 2
    const left = x - width / 2
    const top = y + radius + 6 / scale
    const rect: LabelRect = { x: left, y: top, w: width, h: height }
    const grid = labelGridRef.current
    if (!options.force && overlapsLabelGrid(rect, grid, 2 / scale)) return
    addLabelToGrid(rect, grid)
    roundRect(context, left, top, width, height, 4 / scale)
    context.fillStyle = colors.labelBg
    context.fill()
    context.lineWidth = (options.selected ? 1.1 : 0.8) / scale
    context.strokeStyle = options.selected
      ? withAlpha(colors.accent, 0.55)
      : withAlpha(colors.label, 0.12)
    context.stroke()
    context.fillStyle = options.selected ? colors.accent : colors.label
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(label, x, top + height / 2 + 0.5 / scale)
  }

  function drawNode(
    node: GraphNode,
    context: CanvasRenderingContext2D,
    scale: number,
  ): void {
    const colors = colorsRef.current
    const x = node.x ?? 0
    const y = node.y ?? 0
    const radius = nodeRadius(node)
    if (!isInViewport(x, y, radius + 24 / scale)) return
    const dimmed = isDimmed(node.id)
    const isSelected = node.id === selectedIdRef.current
    const isHovered = node.id === hoveredIdRef.current
    const isMatch = matchingIdsRef.current.has(node.id)
    const isCenter = node.id === centerIdRef.current
    const focus = focusNodeId()

    context.save()
    context.globalAlpha = dimmed ? 0.16 : 1

    if (isSelected) {
      context.beginPath()
      context.arc(x, y, radius + 7, 0, Math.PI * 2)
      context.fillStyle = withAlpha(colors.accent, 0.13)
      context.fill()
    }

    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    if (node.kind === 'unresolved') {
      context.fillStyle = withAlpha(colors.danger, 0.12)
      context.fill()
      context.setLineDash([3 / scale, 2.5 / scale])
      context.lineWidth = 1.6 / scale
      context.strokeStyle = colors.danger
      context.stroke()
      context.setLineDash([])
    } else {
      context.fillStyle = nodeBaseColor(node)
      context.fill()
      context.lineWidth = 1.5 / scale
      context.strokeStyle = colors.labelBg
      context.stroke()
    }

    if (isCenter) {
      context.beginPath()
      context.arc(x, y, radius + 3.5, 0, Math.PI * 2)
      context.lineWidth = 1.6 / scale
      context.strokeStyle = withAlpha(colors.label, 0.5)
      context.stroke()
    }
    if (isMatch) {
      context.beginPath()
      context.arc(x, y, radius + 4, 0, Math.PI * 2)
      context.lineWidth = 2 / scale
      context.strokeStyle = colors.accent
      context.stroke()
    }
    if (isSelected || isHovered) {
      context.beginPath()
      context.arc(x, y, radius + 4, 0, Math.PI * 2)
      context.lineWidth = 2.2 / scale
      context.strokeStyle = colors.accent
      context.stroke()
    }
    context.restore()

    const highlightedLabel =
      isSelected ||
      isHovered ||
      isMatch ||
      (focus !== null && focusIdsRef.current.has(node.id))
    if (
      !highlightedLabel &&
      focus === null &&
      !localQueryRef.current &&
      shouldDrawNodeLabel(node, scale)
    ) {
      drawNodeLabel(context, node, scale, colors, { selected: false, force: false })
    }
  }

  function paintPointer(
    node: GraphNode,
    color: string,
    context: CanvasRenderingContext2D,
  ): void {
    const x = node.x ?? 0
    const y = node.y ?? 0
    // Hit areas must not be culled with a stale viewport: the shadow canvas is
    // refreshed before onRenderFramePre each cycle, and only every ~800ms.
    context.fillStyle = color
    context.beginPath()
    context.arc(x, y, nodeRadius(node) + 5, 0, Math.PI * 2)
    context.fill()
  }

  function drawOverlayLabels(
    context: CanvasRenderingContext2D,
    scale: number,
  ): void {
    const colors = colorsRef.current
    const byId = workNodesByIdRef.current

    if (layoutRef.current === 'cluster') {
      for (const center of clusterCentersRef.current) {
        const labelHeight = 16 / scale
        if (
          !isInViewport(
            center.x,
            center.y - center.radius - labelHeight,
            center.radius + 40 / scale,
          )
        ) {
          continue
        }
        const groupColor = groupColorsRef.current.get(center.group) ?? colors.node
        const fontSize = 12 / scale
        context.font = `600 ${fontSize}px ${LABEL_FONT}`
        const text = `${center.group} · ${center.count}`
        const textWidth = context.measureText(text).width
        const padX = 7 / scale
        const padY = 4 / scale
        const width = textWidth + padX * 2
        const height = fontSize + padY * 2
        const left = center.x - width / 2
        const top = center.y - center.radius - height - 12 / scale
        roundRect(context, left, top, width, height, 6 / scale)
        context.fillStyle = colors.labelBg
        context.fill()
        context.lineWidth = 1 / scale
        context.strokeStyle = withAlpha(groupColor, 0.45)
        context.stroke()
        context.fillStyle = colors.label
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillText(text, center.x, top + height / 2 + 0.5 / scale)
      }
    }

    const focus = focusNodeId()
    const drawn = new Set<string | number>()
    const draw = (node: GraphNode | undefined, selected: boolean, force: boolean) => {
      if (!node || drawn.has(node.id)) return
      drawn.add(node.id)
      drawNodeLabel(context, node, scale, colors, { selected, force })
    }

    if (focus !== null) {
      draw(byId.get(focus), true, true)
      const focusNeighbors = (adjacencyRef.current.get(focus) ?? []).slice(0, 12)
      for (const neighbor of focusNeighbors) {
        draw(byId.get(neighbor.node.id), false, false)
      }
    }

    if (matchingIdsRef.current.size > 0) {
      let count = 0
      for (const id of matchingIdsRef.current) {
        if (count >= 24) break
        draw(byId.get(id), false, false)
        count += 1
      }
    }

    if (
      focus === null &&
      selectedIdRef.current === null &&
      centerIdRef.current !== null &&
      layoutRef.current !== 'cluster' &&
      scale < 0.95
    ) {
      draw(byId.get(centerIdRef.current), true, true)
    }
  }

  function repaint(): void {
    const graph = graphRef.current
    if (!graph) return
    graph
      .nodeColor((node) => nodeBaseColor(node))
      .linkColor((link) => linkColor(link))
      .linkWidth((link) => linkWidth(link))
      .linkDirectionalArrowLength((link) => linkArrowLength(link))
      .linkDirectionalArrowColor(() => colorsRef.current.accent)
      .nodeCanvasObject((node, context, scale) => drawNode(node, context, scale))
  }

  const MAX_FIT_ZOOM = 2.5
  const MIN_FIT_ZOOM = 0.12

  /** Fit the selected nodes with a sane zoom ceiling (force-graph's own fit over-zooms tiny graphs). */
  function fitGraph(
    duration = 420,
    padding = 76,
    nodeFilter?: (node: GraphNode) => boolean,
  ): void {
    const graph = graphRef.current
    const container = containerRef.current
    if (!graph || !container) return
    const nodes = workNodesRef.current.filter(
      (node) =>
        (!nodeFilter || nodeFilter(node)) &&
        typeof node.x === 'number' &&
        typeof node.y === 'number',
    )
    if (nodes.length === 0) return
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const node of nodes) {
      const radius = nodeRadius(node) + 10
      minX = Math.min(minX, (node.x ?? 0) - radius)
      maxX = Math.max(maxX, (node.x ?? 0) + radius)
      minY = Math.min(minY, (node.y ?? 0) - radius)
      maxY = Math.max(maxY, (node.y ?? 0) + radius)
    }
    const width = container.clientWidth
    const height = container.clientHeight
    if (width <= 0 || height <= 0) return
    const pad = Math.min(padding, width / 4, height / 4)
    const spanX = Math.max(1, maxX - minX)
    const spanY = Math.max(1, maxY - minY)
    const targetZoom = Math.min(
      MAX_FIT_ZOOM,
      (width - pad * 2) / spanX,
      (height - pad * 2) / spanY,
    )
    if (!Number.isFinite(targetZoom) || targetZoom <= 0) return
    const zoom = Math.max(MIN_FIT_ZOOM, targetZoom)
    const centerX = (minX + maxX) / 2
    const centerY = (minY + maxY) / 2
    if (duration > 0) {
      graph.centerAt(centerX, centerY, duration)
      graph.zoom(zoom, duration)
    } else {
      graph.centerAt(centerX, centerY)
      graph.zoom(zoom)
    }
  }

  function applyPhysics(mode: GraphLayout, fit: boolean): void {
    const graph = graphRef.current
    if (!graph) return
    layoutRef.current = mode
    const workNodes = workNodesRef.current
    if (workNodes.length === 0) return
    if (mode === 'force') {
      for (const node of workNodes) {
        node.fx = undefined
        node.fy = undefined
      }
      seedForceLayout(workNodes)
      const charge = graph.d3Force('charge')
      if (charge) {
        charge.strength(-190)
        charge.distanceMax?.(900)
      }
      const link = graph.d3Force('link')
      if (link) {
        link.distance(64)
        link.strength(0.22)
      }
      graph
        .d3AlphaDecay(0.045)
        .d3VelocityDecay(0.48)
        .cooldownTicks(90)
        .cooldownTime(1800)
      fitOnStopRef.current = fit
      graph.d3ReheatSimulation()
    } else {
      for (const node of workNodes) {
        node.fx = undefined
        node.fy = undefined
      }
      if (mode === 'cluster') {
        clusterCentersRef.current = computeClusterLayout(workNodes)
      } else {
        clusterCentersRef.current = []
        computeRadialLayout(workNodes, centerIdRef.current)
      }
      graph.cooldownTicks(0)
      fitOnStopRef.current = false
      window.requestAnimationFrame(() => {
        fitGraph(380, 74)
        repaint()
      })
    }
  }

  function applyGraphData(
    apiNodes: GraphNode[],
    rawEdges: RawGraphLink[],
    mode: GraphLayout,
  ): void {
    const graph = graphRef.current
    if (!graph) return
    const workNodes: GraphNode[] = apiNodes
      .map((node) => {
        const group = nodeGroup(node)
        return {
          ...node,
          __group: group,
          __color: groupColorsRef.current.get(group) ?? colorsRef.current.node,
        }
      })
      .sort(
        (left, right) =>
          right.degree - left.degree || left.title.localeCompare(right.title, 'zh-CN'),
      )
    workNodesRef.current = workNodes
    workNodesByIdRef.current = new Map(workNodes.map((node) => [node.id, node]))
    nodeCountRef.current = workNodes.length
    clusterCentersRef.current = []
    const links: GraphLink[] = rawEdges.map((edge) => ({
      ...edge,
      source: edge.source,
      target: edge.target,
      __baseWidth: Math.min(1.5, 0.7 + Math.log2(edge.weight + 1) * 0.22),
    }))
    graph.graphData({ nodes: workNodes, links })
    applyPhysics(mode, true)
    repaint()
  }

  async function load(): Promise<void> {
    const graph = graphRef.current
    if (!graph) return
    if (scope === 'local' && !path && docId === undefined) return
    const token = ++requestTokenRef.current
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({
        scope,
        depth: String(depth),
        limit: String(limit),
        include_unresolved: String(showUnresolved),
      })
      if (scope === 'local') {
        if (docId !== undefined) params.set('doc', String(docId))
        else if (path) params.set('path', path)
      } else {
        if (tag) params.set('tag', tag)
        if (folder) params.set('folder', folder)
        if (debouncedQuery) params.set('q', debouncedQuery)
      }
      const data = await api.get<GraphResponse>(`/graph?${params.toString()}`)
      if (token !== requestTokenRef.current) return

      apiNodesRef.current = data.nodes
      rawEdgesRef.current = data.edges
      nodesByIdRef.current = new Map(data.nodes.map((node) => [node.id, node]))
      searchIndexRef.current = data.nodes.map((node) => ({
        node,
        title: node.title.toLowerCase(),
        path: node.path.toLowerCase(),
      }))
      adjacencyRef.current = buildAdjacency(data.nodes, data.edges)
      centerIdRef.current = data.center ?? null
      setCenterId(data.center ?? null)

      const colorResult = groupColorMap(data.nodes, colorsRef.current.groups)
      groupColorsRef.current = colorResult.colors
      setGroups(colorResult.groups)

      if (
        selectedIdRef.current !== null &&
        !nodesByIdRef.current.has(selectedIdRef.current)
      ) {
        selectedIdRef.current = null
        setSelectedId(null)
      }
      hoveredIdRef.current = null
      cancelPendingHover()
      setHoverInfo(null)
      updateFocusState()

      setNodes(data.nodes)
      setStats({
        nodeCount: data.nodes.length,
        edgeCount: data.edges.length,
        totalMatching: data.stats.total_matching,
        truncated: data.truncated,
      })
      applyGraphData(data.nodes, data.edges, layoutRef.current)
    } catch (err) {
      if (token !== requestTokenRef.current) return
      setError(err instanceof Error ? err.message : '加载图谱失败')
      if (apiNodesRef.current.length === 0) {
        graph.graphData({ nodes: [], links: [] })
        workNodesRef.current = []
        workNodesByIdRef.current = new Map()
        searchIndexRef.current = []
        nodeCountRef.current = 0
        setNodes([])
        setStats({ nodeCount: 0, edgeCount: 0, totalMatching: 0, truncated: false })
      }
    } finally {
      if (token === requestTokenRef.current) setLoading(false)
    }
  }

  function handleEngineStop(): void {
    if (!fitOnStopRef.current) return
    fitOnStopRef.current = false
    fitGraph(420, 76)
  }

  function handleThemeApplied(): void {
    colorsRef.current = readGraphColors(
      containerRef.current?.closest('.graph-shell') ?? null,
    )
    const colorResult = groupColorMap(apiNodesRef.current, colorsRef.current.groups)
    groupColorsRef.current = colorResult.colors
    setGroups(colorResult.groups)
    for (const node of workNodesRef.current) {
      const group = node.__group ?? nodeGroup(node)
      node.__color = colorResult.colors.get(group) ?? colorsRef.current.node
    }
    repaint()
  }

  function buildHoverInfo(apiNode: GraphNode, clientX: number, clientY: number): GraphHoverInfo {
    const group = nodeGroup(apiNode)
    const color = groupColorsRef.current.get(group) ?? colorsRef.current.node
    return {
      node: apiNode,
      x: Math.max(12, Math.min(window.innerWidth - 280, clientX + 16)),
      y: Math.max(12, Math.min(window.innerHeight - 120, clientY + 16)),
      groupName: group,
      groupColor: color,
    }
  }

  function cancelPendingHover(): void {
    if (hoverFrameRef.current !== undefined) {
      window.cancelAnimationFrame(hoverFrameRef.current)
      hoverFrameRef.current = undefined
    }
    pendingHoverRef.current = null
  }

  function scheduleHoverUpdate(apiNode: GraphNode, clientX: number, clientY: number): void {
    pendingHoverRef.current = { node: apiNode, x: clientX, y: clientY }
    if (hoverFrameRef.current !== undefined) return
    hoverFrameRef.current = window.requestAnimationFrame(() => {
      hoverFrameRef.current = undefined
      const pending = pendingHoverRef.current
      if (!pending) return
      pendingHoverRef.current = null
      setHoverInfo(buildHoverInfo(pending.node, pending.x, pending.y))
    })
  }

  function selectNode(node: GraphNode): void {
    selectedIdRef.current = node.id
    setSelectedId(node.id)
    cancelPendingHover()
    setHoverInfo(null)
    updateFocusState()
    const workNode = workNodesByIdRef.current.get(node.id)
    if (workNode && typeof workNode.x === 'number' && typeof workNode.y === 'number') {
      graphRef.current?.centerAt(workNode.x, workNode.y, 320)
    }
    repaint()
  }

  function handleNodeClick(node: GraphNode, event?: MouseEvent): void {
    event?.preventDefault()
    const now = performance.now()
    const last = lastClickRef.current
    if (last && last.id === node.id && now - last.time < 360) {
      lastClickRef.current = null
      if (node.kind === 'doc' && node.path) {
        navigate(docPathToUrl(node.path))
      }
      return
    }
    lastClickRef.current = { id: node.id, time: now }
    selectNode(node)
  }

  function handleNodeHover(node: GraphNode | null): void {
    hoveredIdRef.current = node ? node.id : null
    updateFocusState()
    if (!node) {
      cancelPendingHover()
      setHoverInfo(null)
    } else {
      const apiNode = nodesByIdRef.current.get(node.id) ?? node
      scheduleHoverUpdate(apiNode, pointerRef.current.x, pointerRef.current.y)
    }
    repaint()
  }

  function handleBackgroundClick(): void {
    hoveredIdRef.current = null
    selectedIdRef.current = null
    setSelectedId(null)
    cancelPendingHover()
    setHoverInfo(null)
    updateFocusState()
    repaint()
  }

  function closeDetail(): void {
    selectedIdRef.current = null
    setSelectedId(null)
    updateFocusState()
    repaint()
  }

  function openDoc(node: GraphNode): void {
    if (node.kind === 'doc' && node.path) navigate(docPathToUrl(node.path))
  }

  function focusNeighbors(node: GraphNode): void {
    const ids = neighborIdSet(adjacencyRef.current, node.id)
    fitGraph(420, 82, (item) => ids.has(item.id))
  }

  function handleFit(): void {
    fitOnStopRef.current = false
    fitGraph(420, 76)
  }

  function handleZoomIn(): void {
    const graph = graphRef.current
    if (!graph) return
    fitOnStopRef.current = false
    graph.zoom(Math.min(8, graph.zoom() * 1.25), 180)
  }

  function handleZoomOut(): void {
    const graph = graphRef.current
    if (!graph) return
    fitOnStopRef.current = false
    graph.zoom(Math.max(0.12, graph.zoom() / 1.25), 180)
  }

  function handleLayoutChange(next: GraphLayout): void {
    if (next === layoutRef.current) return
    layoutRef.current = next
    setLayout(next)
    const graph = graphRef.current
    if (!graph || workNodesRef.current.length === 0) return
    for (const node of workNodesRef.current) {
      node.fx = undefined
      node.fy = undefined
    }
    applyPhysics(next, next === 'force')
    repaint()
  }

  function handleClearFilters(): void {
    setQuery('')
    setDebouncedQuery('')
    setTag('')
    setFolder('')
    setShowUnresolved(false)
  }

  function handleSearchSubmit(): void {
    const trimmed = query.trim().toLowerCase()
    if (!trimmed) return
    if (scope === 'local') {
      const match = searchIndexRef.current.find(
        (item) => item.title.includes(trimmed) || item.path.includes(trimmed),
      )
      if (match) selectNode(match.node)
      return
    }
    const first = workNodesRef.current[0]
    if (first) {
      const apiNode = nodesByIdRef.current.get(first.id)
      if (apiNode) selectNode(apiNode)
    }
  }

  function resize(): void {
    const graph = graphRef.current
    const container = containerRef.current
    if (!graph || !container) return
    const width = container.clientWidth
    const height = container.clientHeight
    if (width > 0 && height > 0) graph.width(width).height(height)
  }

  function scheduleReload(): void {
    window.clearTimeout(reloadTimerRef.current)
    reloadTimerRef.current = window.setTimeout(() => {
      void load()
    }, 280)
  }

  // Create the force-graph instance once.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    colorsRef.current = readGraphColors(container.closest('.graph-shell'))

    const instance = new ForceGraph<GraphNode, GraphLink>(container)
    graphRef.current = instance
    instance
      .backgroundColor('rgba(0, 0, 0, 0)')
      .nodeId('id')
      .nodeLabel(() => '')
      .nodeVal((node) => 1 + node.degree)
      .nodeColor((node) => nodeBaseColor(node))
      .linkColor((link) => linkColor(link))
      .linkWidth((link) => linkWidth(link))
      .linkDirectionalArrowLength((link) => linkArrowLength(link))
      .linkDirectionalArrowRelPos(1)
      .linkDirectionalArrowColor(() => colorsRef.current.accent)
      .nodeCanvasObject((node, context, scale) => drawNode(node, context, scale))
      .nodePointerAreaPaint((node, color, context) => paintPointer(node, color, context))
      .onRenderFramePre((_context, scale) => {
        const graph = graphRef.current
        const container = containerRef.current
        if (!graph || !container) {
          viewportRef.current = null
          return
        }
        const zoom = Math.max(0.05, scale || 1)
        const center = graph.centerAt()
        const halfWidth = (container.clientWidth || 1) / (2 * zoom)
        const halfHeight = (container.clientHeight || 1) / (2 * zoom)
        const pad = 32 / zoom
        viewportRef.current = {
          minX: center.x - halfWidth - pad,
          maxX: center.x + halfWidth + pad,
          minY: center.y - halfHeight - pad,
          maxY: center.y + halfHeight + pad,
        }
        labelGridRef.current = {
          cell: Math.max(32, 96 / zoom),
          buckets: new Map(),
        }
      })
      .onRenderFramePost((context, scale) => drawOverlayLabels(context, scale))
      .onNodeHover((node) => handleNodeHover(node))
      .onNodeClick((node, event) => handleNodeClick(node, event))
      .onBackgroundClick(() => handleBackgroundClick())
      .onEngineStop(() => handleEngineStop())
      .enableNodeDrag(true)
      .enablePointerInteraction(true)

    const charge = instance.d3Force('charge')
    if (charge) {
      charge.strength(-190)
      charge.distanceMax?.(900)
    }
    const link = instance.d3Force('link')
    if (link) {
      link.distance(64)
      link.strength(0.22)
    }

    const observer = new ResizeObserver(() => resize())
    observer.observe(container)
    window.addEventListener(APP_EVENT.themeApplied, handleThemeApplied)
    const handleMove = (event: PointerEvent) => {
      pointerRef.current = { x: event.clientX, y: event.clientY }
      const id = hoveredIdRef.current
      if (id === null) return
      const apiNode = nodesByIdRef.current.get(id)
      if (!apiNode) return
      scheduleHoverUpdate(apiNode, event.clientX, event.clientY)
    }
    const handleLeave = () => {
      hoveredIdRef.current = null
      cancelPendingHover()
      setHoverInfo(null)
      updateFocusState()
      repaint()
    }
    container.addEventListener('pointermove', handleMove)
    container.addEventListener('pointerleave', handleLeave)

    resize()
    initializedRef.current = true

    return () => {
      window.clearTimeout(reloadTimerRef.current)
      cancelPendingHover()
      window.removeEventListener(APP_EVENT.themeApplied, handleThemeApplied)
      container.removeEventListener('pointermove', handleMove)
      container.removeEventListener('pointerleave', handleLeave)
      observer.disconnect()
      instance._destructor()
      graphRef.current = null
      initializedRef.current = false
    }
    // Functions and state are read through refs so the graph instance is created once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Load whenever query scope or filters change.
  useEffect(() => {
    if (!initializedRef.current) return
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, path, docId, depth, limit, tag, folder, showUnresolved, globalSearch])

  // Local graph search highlights matching nodes client-side.
  useEffect(() => {
    if (scope === 'global') {
      localQueryRef.current = ''
      matchingIdsRef.current = new Set()
      setLocalMatchCount(null)
      repaint()
      return
    }
    const trimmed = query.trim().toLowerCase()
    localQueryRef.current = trimmed
    if (!trimmed) {
      matchingIdsRef.current = new Set()
      setLocalMatchCount(null)
    } else {
      const matches = new Set<string | number>()
      for (const item of searchIndexRef.current) {
        if (item.title.includes(trimmed) || item.path.includes(trimmed)) {
          matches.add(item.node.id)
        }
      }
      matchingIdsRef.current = matches
      setLocalMatchCount(matches.size)
    }
    repaint()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, nodes, scope])

  useEffect(() => {
    handleThemeApplied()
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

  useEffect(() => {
    if (scope !== 'global') return
    let cancelled = false
    api
      .get<{ items: Array<{ name: string; count: number }> }>('/tags')
      .then((result) => {
        if (!cancelled) setTags(result.items ?? [])
      })
      .catch(() => {
        /* tags are optional */
      })
    api
      .get<{ nodes: TreeApiNode[] }>('/tree')
      .then((result) => {
        if (!cancelled) setFolders(collectFolders(result.nodes ?? []))
      })
      .catch(() => {
        /* folders are optional */
      })
    return () => {
      cancelled = true
    }
  }, [scope])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (selectedIdRef.current !== null) {
        closeDetail()
      } else if (query) {
        setQuery('')
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  const centerTitle = useMemo(() => {
    if (centerId === null) return null
    return nodes.find((node) => node.id === centerId)?.title ?? null
  }, [centerId, nodes])

  const title = scope === 'global' ? '全部图谱' : '关系图谱'
  const subtitle =
    scope === 'global'
      ? '按标签与目录筛选，点击节点查看引用关系，双击打开文档'
      : centerTitle
        ? `当前文档：${centerTitle}`
        : '当前文档的引用关系'

  const handleRetry = useCallback(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, path, docId, depth, limit, tag, folder, showUnresolved, debouncedQuery])

  type StageHandlers = {
    onSearchSubmit: () => void
    onLayoutChange: (value: GraphLayout) => void
    onFit: () => void
    onZoomIn: () => void
    onZoomOut: () => void
    onClearFilters: () => void
    onSelectNode: (node: GraphNode) => void
    onCloseDetail: () => void
    onOpenDoc: (node: GraphNode) => void
    onFocusNeighbors: (node: GraphNode) => void
  }
  const handlersRef = useRef<StageHandlers | null>(null)
  handlersRef.current = {
    onSearchSubmit: handleSearchSubmit,
    onLayoutChange: handleLayoutChange,
    onFit: handleFit,
    onZoomIn: handleZoomIn,
    onZoomOut: handleZoomOut,
    onClearFilters: handleClearFilters,
    onSelectNode: selectNode,
    onCloseDetail: closeDetail,
    onOpenDoc: openDoc,
    onFocusNeighbors: focusNeighbors,
  }
  const stableHandlers = useMemo<StageHandlers>(
    () => ({
      onSearchSubmit: () => handlersRef.current?.onSearchSubmit(),
      onLayoutChange: (value) => handlersRef.current?.onLayoutChange(value),
      onFit: () => handlersRef.current?.onFit(),
      onZoomIn: () => handlersRef.current?.onZoomIn(),
      onZoomOut: () => handlersRef.current?.onZoomOut(),
      onClearFilters: () => handlersRef.current?.onClearFilters(),
      onSelectNode: (node) => handlersRef.current?.onSelectNode(node),
      onCloseDetail: () => handlersRef.current?.onCloseDetail(),
      onOpenDoc: (node) => handlersRef.current?.onOpenDoc(node),
      onFocusNeighbors: (node) => handlersRef.current?.onFocusNeighbors(node),
    }),
    [],
  )

  return (
    <>
      <GraphStage
        scope={scope}
        title={title}
        subtitle={subtitle}
        containerRef={containerRef}
        loading={loading}
        error={error}
        nodeCount={stats.nodeCount}
        edgeCount={stats.edgeCount}
        truncated={stats.truncated}
        totalMatching={stats.totalMatching}
        query={query}
        onQueryChange={setQuery}
        onSearchSubmit={stableHandlers.onSearchSubmit}
        tags={tags}
        tag={tag}
        onTagChange={setTag}
        folders={folders}
        folder={folder}
        onFolderChange={setFolder}
        showUnresolved={showUnresolved}
        onToggleUnresolved={setShowUnresolved}
        layout={layout}
        onLayoutChange={stableHandlers.onLayoutChange}
        onFit={stableHandlers.onFit}
        onZoomIn={stableHandlers.onZoomIn}
        onZoomOut={stableHandlers.onZoomOut}
        onRetry={handleRetry}
        onClearFilters={stableHandlers.onClearFilters}
        filtersActive={filtersActive}
        groups={groups}
        selectedNode={selectedNode}
        selectedGroup={selectedGroup}
        neighbors={neighbors}
        onSelectNode={stableHandlers.onSelectNode}
        onCloseDetail={stableHandlers.onCloseDetail}
        onOpenDoc={stableHandlers.onOpenDoc}
        onFocusNeighbors={stableHandlers.onFocusNeighbors}
        localMatchCount={localMatchCount}
      />
      <GraphHoverCard hoverInfo={hoverInfo} />
    </>
  )
}
