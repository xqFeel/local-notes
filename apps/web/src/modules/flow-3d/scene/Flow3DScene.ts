import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { flow3dEdgeColor, flow3dNodeColor } from '../model/presets'
import {
  buildResizeAnchor,
  clampNodeSize,
  clampNumber,
  clampWaypoint,
  findFreeNodePosition,
  frameBounds,
  nodeBounds,
  portPoint,
  resolveAnchoredResize,
  resolveFrameMove,
  resolveNodePosition,
  snapToGrid,
  worldBounds,
  type Vec3,
  type ResizeAnchor,
} from '../model/geometry'
import {
  buildEdgePath,
  nearestPointOnPolyline,
  polylineLength,
} from '../model/routing'
import {
  DEFAULT_NODE_OPACITY,
  MAX_NODE_OPACITY,
  MIN_NODE_OPACITY,
  defaultNodeSize,
  faceVector,
  type Flow3DEdge,
  type Flow3DEdgeShape,
  type Flow3DFace,
  type Flow3DFrame,
  type Flow3DGrid,
  type Flow3DNode,
  type Flow3DPrimitive,
} from '../model/types'
import {
  FLOW_TILE_SPACING,
  LINE_CORNER_RADIUS,
  LINE_FLOW_RADIUS,
  LINE_RADIUS,
  PIPE_FLOW_RADIUS,
  PIPE_RADIUS,
  createFlowTexture,
  createPipeGeometry,
  createPolylineCurve,
  createRoundedCurve,
  createTubeGeometry,
} from './edgeGeometry'
import { createNodeLabelTexture } from './nodeLabel'
import { useFlow3DStore, type Flow3DState } from '../store/flow3dStore'

const SELECTED_EMISSIVE = 0.55
const HOVER_EMISSIVE = 0.3
const VIEWPORT_TTL_MS = 7 * 24 * 60 * 60 * 1000
const FLOW_PIPE_SPEED = 1.2
const FLOW_LINE_SPEED = 1.65
const RESIZE_FACES: Flow3DFace[] = ['+x', '-x', '+y', '-y', '+z', '-z']
const RESIZE_CORNERS: ResizeSigns[] = [
  { x: 1, y: 1, z: 1 },
  { x: 1, y: 1, z: -1 },
  { x: 1, y: -1, z: 1 },
  { x: 1, y: -1, z: -1 },
  { x: -1, y: 1, z: 1 },
  { x: -1, y: 1, z: -1 },
  { x: -1, y: -1, z: 1 },
  { x: -1, y: -1, z: -1 },
]

interface NodeVisual {
  mesh: THREE.Mesh
  material: THREE.MeshStandardMaterial
  primitive: Flow3DPrimitive
  theme: string
  opacity: number
  labelSprite: THREE.Sprite
  labelMaterial: THREE.SpriteMaterial
  labelTexture: THREE.CanvasTexture
  label: string
  labelAspect: number
  source: Flow3DNode
}

interface FrameVisual {
  visual: THREE.LineSegments
  hit: THREE.Mesh
  material: THREE.LineBasicMaterial
  labelSprite: THREE.Sprite
  labelMaterial: THREE.SpriteMaterial
  labelTexture: THREE.CanvasTexture
  labelText: string
  labelAspect: number
  source: Flow3DFrame
}

interface EdgeVisual {
  mesh: THREE.Mesh
  material: THREE.MeshStandardMaterial
  points: Vec3[]
  routeSignature: string
  colorType: string
  edgeShape: Flow3DEdgeShape
  flowMesh: THREE.Mesh | null
  flowMaterial: THREE.MeshBasicMaterial | null
  flowTexture: THREE.CanvasTexture | null
  flowSpacing: number
  labelSprite: THREE.Sprite | null
  labelMaterial: THREE.SpriteMaterial | null
  labelTexture: THREE.CanvasTexture | null
  labelText: string
  labelT: number
}

type ResizeSigns = { x: 1 | -1; y: 1 | -1; z: 1 | -1 }

type ResizeHandleSpec =
  | { kind: 'corner'; nodeId: string; signs: ResizeSigns }
  | { kind: 'face'; nodeId: string; face: Flow3DFace }

interface ActiveResizeDrag {
  kind: 'resize'
  nodeId: string
  spec: ResizeHandleSpec
  anchor: ResizeAnchor
  startNode: Flow3DNode
  startSize: Vec3
  startPosition: Vec3
  startX: number
  startY: number
  moved: boolean
  lastPosition: Vec3
  lastSize: Vec3
  lineOrigin: Vec3 | null
  axisVector: Vec3 | null
  startAxisT: number
  cornerPoint: Vec3 | null
  planeNormal: Vec3 | null
  signs: ResizeSigns | null
  screenAxisDir: { x: number; y: number } | null
  screenAxisScale: number
  screenDiameterDir: { x: number; y: number } | null
  screenDiameterScale: number
  cylinderFaceSignY: 1 | -1
}

type ActiveDrag =
  | { kind: 'node'; nodeId: string; startX: number; startY: number; startPoint: Vec3; moved: boolean; proxy: THREE.Mesh | null }
  | { kind: 'frame'; frameId: string; startX: number; startY: number; startPoint: Vec3; moved: boolean; last: Vec3 | null }
  | {
      kind: 'waypoint'
      edgeId: string
      index: number
      startX: number
      startY: number
      startPoint: Vec3
      moved: boolean
    }
  | {
      kind: 'connection'
      sourceId: string
      sourceFace: Flow3DFace
      startPoint: Vec3
      targetId: string | null
      targetFace: Flow3DFace | null
    }
  | { kind: 'placement'; primitive: Flow3DPrimitive | null; ghost: THREE.Mesh | null; point: Vec3 | null }
  | ActiveResizeDrag

type ViewportCache = {
  position: [number, number, number]
  target: [number, number, number]
  at: number
}

export interface Flow3DSceneOptions {
  viewportKey?: string
  readOnly?: boolean
}

function toVec3(value: THREE.Vector3): Vec3 {
  return [value.x, value.y, value.z]
}

function isResizablePrimitive(primitive: Flow3DPrimitive): boolean {
  return primitive === 'box' || primitive === 'roundedBox' || primitive === 'cylinder'
}

function faceAxis(face: Flow3DFace): 'x' | 'y' | 'z' {
  if (face === '+x' || face === '-x') return 'x'
  if (face === '+y' || face === '-y') return 'y'
  return 'z'
}

function faceSign(face: Flow3DFace): 1 | -1 {
  return face.startsWith('+') ? 1 : -1
}

function axisVector(axis: 'x' | 'y' | 'z'): Vec3 {
  return axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1]
}

function axisIndex(axis: 'x' | 'y' | 'z'): number {
  return axis === 'x' ? 0 : axis === 'y' ? 1 : 2
}

function faceKey(face: Flow3DFace): string {
  return `face:${face}`
}

function cornerKey(signs: ResizeSigns): string {
  return `corner:${signs.x}:${signs.y}:${signs.z}`
}

function handleSpecKey(spec: ResizeHandleSpec): string {
  return spec.kind === 'corner' ? cornerKey(spec.signs) : faceKey(spec.face)
}

function sameResizeSpec(a: ResizeHandleSpec | null, b: ResizeHandleSpec | null): boolean {
  if (!a || !b) return a === b
  return a.kind === b.kind && a.nodeId === b.nodeId && handleSpecKey(a) === handleSpecKey(b)
}

function pointAlongPolyline(points: Vec3[], t: number): Vec3 {
  if (!points.length) return [0, 0, 0]
  if (points.length === 1) return points[0]!
  let total = 0
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index]!
    const b = points[index + 1]!
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  }
  if (total <= 1e-6) return points[0]!
  const target = clampNumber(t, 0, 1) * total
  let passed = 0
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index]!
    const b = points[index + 1]!
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    if (passed + length >= target) {
      const alpha = length > 1e-6 ? (target - passed) / length : 0
      return [
        a[0] + (b[0] - a[0]) * alpha,
        a[1] + (b[1] - a[1]) * alpha,
        a[2] + (b[2] - a[2]) * alpha,
      ]
    }
    passed += length
  }
  return points[points.length - 1]!
}

export class Flow3DScene {
  private readonly container: HTMLElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly controls: OrbitControls
  private readonly transformControls: TransformControls
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointer = new THREE.Vector2()
  private readonly unitsGroup = new THREE.Group()
  private readonly nodesGroup = new THREE.Group()
  private readonly framesGroup = new THREE.Group()
  private readonly edgesGroup = new THREE.Group()
  private readonly portsGroup = new THREE.Group()
  private readonly waypointsGroup = new THREE.Group()
  private readonly proxyGroup = new THREE.Group()
  private readonly resizeGroup = new THREE.Group()
  private readonly geometries = new Map<Flow3DPrimitive, THREE.BufferGeometry>()
  private readonly maxAnisotropy: number
  private readonly nodeVisuals = new Map<string, NodeVisual>()
  private readonly frameVisuals = new Map<string, FrameVisual>()
  private readonly edgeVisuals = new Map<string, EdgeVisual>()
  private readonly portPool: THREE.Mesh[] = []
  private readonly portGeometry = new THREE.SphereGeometry(1, 12, 8)
  private readonly portMaterial = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    emissive: 0x94a3b8,
    emissiveIntensity: 0.5,
  })
  private readonly portHoverMaterial = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.5,
  })
  private readonly waypointMeshes: THREE.Mesh[] = []
  private readonly resizeCornerGeometry = new THREE.SphereGeometry(0.1, 12, 8)
  private readonly resizeFaceGeometry = new THREE.SphereGeometry(0.085, 12, 8)
  private readonly resizePlaneGeometry = new THREE.PlaneGeometry(1, 1)
  private readonly resizeCircleGeometry = new THREE.CircleGeometry(0.5, 36)
  private readonly resizeNormalMaterial = new THREE.MeshBasicMaterial({ color: 0xf8fafc })
  private readonly resizeHoverMaterial = new THREE.MeshBasicMaterial({ color: 0xf59e0b })
  private readonly resizeHighlightMaterial = new THREE.MeshBasicMaterial({
    color: 0x60a5fa,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  private readonly resizeCornerHandles: THREE.Mesh[] = []
  private readonly resizeFaceHandles: THREE.Mesh[] = []
  private readonly resizeHandleSpecs = new Map<THREE.Mesh, ResizeHandleSpec>()
  private resizePlaneHighlight: THREE.Mesh | null = null
  private resizeCircleHighlight: THREE.Mesh | null = null
  private resizeHandleNodeId: string | null = null
  private resizeHandlePrimitive: Flow3DPrimitive | null = null
  private resizeHoverNodeId: string | null = null
  private resizeHoveredHandle: ResizeHandleSpec | null = null
  private resizeHighlightFace: Flow3DFace | null = null
  private lastNodes: Flow3DNode[] | null = null
  private lastFrames: Flow3DFrame[] | null = null
  private lastEdges: Flow3DEdge[] | null = null
  private lastGrid: Flow3DGrid | null = null
  private state: Flow3DState | null = null
  private readonly resizeObserver: ResizeObserver
  private raf = 0
  private disposed = false
  private readonly viewportKeyValue: string
  private grid: Flow3DGrid | null = null
  private gridGroup = new THREE.Group()
  private hoveredNodeId: string | null = null
  private hoveredEdgeId: string | null = null
  private hoveredFrameId: string | null = null
  private hoveredPort: { nodeId: string; face: Flow3DFace } | null = null
  private activeDrag: ActiveDrag | null = null
  private pointerDown: { x: number; y: number; blank: boolean } | null = null
  private ignoreNextClick = false
  private transformMode: 'translate' | 'scale' = 'translate'
  private transformDragging = false
  private transformStart: { nodeId: string; position: Vec3; size: Vec3; primitive: Flow3DPrimitive } | null = null
  private transformLastLegal: Vec3 | null = null
  private restoredViewport = false
  private didAutoFit = false
  private tempLine: THREE.Line | null = null
  private placementGhostMaterial: THREE.MeshStandardMaterial | null = null
  private viewportSaveTimer: number | undefined

  constructor(container: HTMLElement, options: Flow3DSceneOptions = {}) {
    this.container = container
    this.viewportKeyValue = options.viewportKey ?? ''

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setClearColor(0x0f172a, 1)
    this.renderer.setSize(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight))
    container.appendChild(this.renderer.domElement)
    this.renderer.domElement.className = 'flow3d-canvas'
    this.maxAnisotropy = Math.min(
      8,
      Math.max(1, this.renderer.capabilities.getMaxAnisotropy()),
    )

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x0f172a)
    this.camera = new THREE.PerspectiveCamera(
      45,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      500,
    )
    this.camera.position.set(14, 12, 16)
    this.camera.lookAt(0, 2, 0)

    this.scene.add(
      new THREE.AmbientLight(0xffffff, 0.7),
      new THREE.HemisphereLight(0xbcd4ff, 0x1e293b, 0.55),
    )
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.95)
    keyLight.position.set(10, 18, 12)
    this.scene.add(keyLight)
    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.35)
    fillLight.position.set(-12, 8, -10)
    this.scene.add(fillLight)

    this.scene.add(
      this.unitsGroup,
      this.gridGroup,
      this.framesGroup,
      this.nodesGroup,
      this.edgesGroup,
      this.portsGroup,
      this.waypointsGroup,
      this.proxyGroup,
      this.resizeGroup,
    )

    this.geometries.set('box', new THREE.BoxGeometry(1, 1, 1))
    this.geometries.set('roundedBox', new RoundedBoxGeometry(1, 1, 1, 4, 0.16))
    this.geometries.set('sphere', new THREE.SphereGeometry(0.5, 24, 16))
    this.geometries.set('cylinder', new THREE.CylinderGeometry(0.5, 0.5, 1, 24))
    this.geometries.set('octahedron', new THREE.OctahedronGeometry(0.5))

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.09
    this.controls.minDistance = 4
    this.controls.maxDistance = 90
    this.controls.minPolarAngle = 0.15
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.ROTATE,
      RIGHT: -1 as unknown as THREE.MOUSE,
    }
    this.controls.touches = {
      ONE: THREE.TOUCH.PAN,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    }

    this.transformControls = new TransformControls(this.camera, this.renderer.domElement)
    this.transformControls.size = 0.8
    this.transformControls.setMode('translate')
    const transformHelper = this.transformControls.getHelper()
    this.scene.add(transformHelper)
    this.transformControls.addEventListener('dragging-changed', (event) => {
      const dragging = Boolean((event as unknown as { value?: boolean }).value)
      this.transformDragging = dragging
      if (dragging) {
        this.controls.enabled = false
        this.takeTransformStart()
      } else {
        this.controls.enabled = true
        this.commitTransform()
      }
    })
    this.transformControls.addEventListener('objectChange', () => {
      if (this.transformDragging) this.constrainTransformObject()
    })

    this.container.addEventListener('pointerdown', this.handlePointerDown, true)
    this.container.addEventListener('click', this.handleClick)
    this.container.addEventListener('dblclick', this.handleDoubleClick)
    window.addEventListener('pointermove', this.handlePointerMove, true)
    window.addEventListener('pointerup', this.handlePointerUp, true)
    window.addEventListener('keydown', this.handleKeyDown, true)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()
    this.restoreViewport()
    this.addControlListener()
    this.renderLoop()
  }

  private onControlsChange = () => {
    this.clampTarget()
  }

  private addControlListener() {
    this.controls.addEventListener('change', this.onControlsChange)
    this.controls.addEventListener('end', this.handleControlEnd)
  }

  private removeControlListener() {
    this.controls.removeEventListener('change', this.onControlsChange)
    this.controls.removeEventListener('end', this.handleControlEnd)
  }

  private readonly handleControlEnd = () => {
    this.persistViewport()
  }

  private clampTarget() {
    if (!this.grid) return
    const bounds = worldBounds(this.grid)
    const target = this.controls.target
    const clampedX = clampNumber(target.x, bounds.min[0], bounds.max[0])
    const clampedY = clampNumber(target.y, bounds.min[1], bounds.max[1])
    const clampedZ = clampNumber(target.z, bounds.min[2], bounds.max[2])
    if (clampedX !== target.x || clampedY !== target.y || clampedZ !== target.z) {
      target.set(clampedX, clampedY, clampedZ)
    }
  }

  resize() {
    if (this.disposed) return
    const width = Math.max(1, this.container.clientWidth)
    const height = Math.max(1, this.container.clientHeight)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height)
  }

  private restoreViewport() {
    if (!this.viewportKeyValue) return
    try {
      const raw = localStorage.getItem(this.viewportKeyValue)
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<ViewportCache>
      if (
        !Array.isArray(parsed.position) ||
        parsed.position.length !== 3 ||
        !Array.isArray(parsed.target) ||
        parsed.target.length !== 3 ||
        typeof parsed.at !== 'number' ||
        Date.now() - parsed.at > VIEWPORT_TTL_MS
      ) {
        return
      }
      this.camera.position.set(
        parsed.position[0]!,
        parsed.position[1]!,
        parsed.position[2]!,
      )
      this.controls.target.set(parsed.target[0]!, parsed.target[1]!, parsed.target[2]!)
      this.controls.update()
      this.restoredViewport = true
    } catch {
      // Ignore invalid cached viewport.
    }
  }

  private persistViewport() {
    if (!this.viewportKeyValue) return
    window.clearTimeout(this.viewportSaveTimer)
    this.viewportSaveTimer = window.setTimeout(() => {
      try {
        const payload: ViewportCache = {
          position: toVec3(this.camera.position),
          target: toVec3(this.controls.target),
          at: Date.now(),
        }
        localStorage.setItem(this.viewportKeyValue, JSON.stringify(payload))
      } catch {
        // Ignore storage failures.
      }
    }, 200)
  }

  fitAll() {
    if (this.disposed) return
    const state = this.state
    const boxes: THREE.Box3[] = []
    if (state) {
      for (const node of state.nodes) {
        const box = nodeBounds(node)
        boxes.push(new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max)))
      }
      for (const frame of state.frames) {
        const box = frameBounds(frame)
        boxes.push(new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max)))
      }
    }
    if (!boxes.length) {
      this.camera.position.set(14, 12, 16)
      this.controls.target.set(0, 2, 0)
      this.controls.update()
      return
    }
    const union = boxes.reduce((acc, box) => acc.union(box))
    const center = new THREE.Vector3()
    const size = new THREE.Vector3()
    union.getCenter(center)
    union.getSize(size)
    const radius = Math.max(3, size.length() / 2)
    const distance = clampNumber(radius / Math.tan((this.camera.fov * Math.PI) / 360), 8, 80)
    const direction = new THREE.Vector3(1, 0.85, 1).normalize()
    this.camera.position.copy(center).addScaledVector(direction, distance)
    this.controls.target.copy(center)
    this.controls.update()
    this.persistViewport()
  }

  resetView() {
    this.camera.position.set(14, 12, 16)
    this.controls.target.set(0, 2, 0)
    this.controls.update()
    this.persistViewport()
  }

  setReadOnly(readOnly: boolean) {
    void readOnly
  }

  startPlacement(primitive: Flow3DPrimitive | 'frame') {
    if (this.state?.readOnly) return
    this.cancelActiveDrag()
    this.activeDrag = primitive === 'frame'
      ? { kind: 'placement', primitive: null, ghost: null, point: null }
      : { kind: 'placement', primitive, ghost: null, point: null }
    this.controls.enabled = false
    this.renderer.domElement.style.cursor = 'crosshair'
  }

  syncState(state: Flow3DState, force = false) {
    this.state = state
    this.syncGrid(state.grid)
    const gridChanged = state.grid !== this.lastGrid
    const nodesChanged = force || state.nodes !== this.lastNodes
    const framesChanged = force || state.frames !== this.lastFrames
    const edgesChanged = force || state.edges !== this.lastEdges
    if (nodesChanged) this.syncNodes(state, force)
    if (framesChanged) this.syncFrames(state, force)
    if (nodesChanged || edgesChanged || gridChanged) {
      this.syncEdges(state, force)
    }
    this.lastNodes = state.nodes
    this.lastFrames = state.frames
    this.lastEdges = state.edges
    this.lastGrid = state.grid
    this.updateSelectionVisuals(state)
    this.updatePortVisuals(state)
    this.updateWaypointVisuals(state)
    this.syncResizeHandles(state)
    this.syncTransformControl()
    if (!this.didAutoFit) {
      this.didAutoFit = true
      if (!this.restoredViewport && (state.nodes.length > 0 || state.frames.length > 0)) {
        this.fitAll()
      }
    }
  }

  syncInteractionState(state: Flow3DState) {
    this.state = state
    this.updateSelectionVisuals(state)
    this.updatePortVisuals(state)
    this.updateWaypointVisuals(state)
    this.syncResizeHandles(state)
    this.syncTransformControl()
  }

  private syncGrid(grid: Flow3DGrid) {
    const previous = this.grid
    if (
      previous &&
      previous.unit === grid.unit &&
      previous.max[0] === grid.max[0] &&
      previous.max[1] === grid.max[1] &&
      previous.max[2] === grid.max[2]
    ) {
      return
    }
    this.grid = grid
    this.gridGroup.clear()
    const [maxX, maxY, maxZ] = grid.max
    const size = Math.max(maxX, maxZ)
    const divisions = Math.max(2, Math.round(size / Math.max(0.25, grid.unit)))
    const gridHelper = new THREE.GridHelper(size, divisions, 0x334155, 0x1e293b)
    gridHelper.position.set(0, 0, 0)
    this.gridGroup.add(gridHelper)
    const boundsGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(maxX, maxY, maxZ))
    const boundsLines = new THREE.LineSegments(
      boundsGeometry,
      new THREE.LineBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.22 }),
    )
    boundsLines.position.set(0, maxY / 2, 0)
    this.gridGroup.add(boundsLines)
  }

  private nodeGeometry(primitive: Flow3DPrimitive): THREE.BufferGeometry {
    return this.geometries.get(primitive) ?? this.geometries.get('box')!
  }

  private labelSpriteSize(
    node: Flow3DNode,
    aspect: number,
  ): [number, number] {
    let height: number
    let maxWidth: number
    if (node.primitive === 'sphere' || node.primitive === 'octahedron') {
      height = Math.min(node.width, node.height, node.depth) * 0.34
      maxWidth = node.width * 0.62
    } else if (node.primitive === 'cylinder') {
      height = Math.min(node.height * 0.48, node.width * 0.34)
      maxWidth = node.width * 0.78
    } else {
      height = Math.min(node.height * 0.5, node.width * 0.6)
      maxWidth = node.width * 0.84
    }
    height = Math.max(0.06, height)
    let width = height * aspect
    if (width > maxWidth) {
      width = maxWidth
      height = width / aspect
    }
    return [width, height]
  }

  private syncNodes(state: Flow3DState, force = false) {
    const seen = new Set<string>()
    for (const node of state.nodes) {
      seen.add(node.id)
      let visual = this.nodeVisuals.get(node.id)
      if (visual && !force && visual.source === node) continue
      const opacity = clampNumber(
        node.opacity ?? DEFAULT_NODE_OPACITY,
        MIN_NODE_OPACITY,
        MAX_NODE_OPACITY,
      )
      if (!visual) {
        const color = flow3dNodeColor(node.theme)
        const material = new THREE.MeshStandardMaterial({
          color,
          roughness: 0.42,
          metalness: 0.08,
          emissive: new THREE.Color(color),
          emissiveIntensity: 0,
          transparent: true,
          opacity,
          depthWrite: opacity >= 0.98,
        })
        const mesh = new THREE.Mesh(this.nodeGeometry(node.primitive), material)
        mesh.userData = { kind: 'node', id: node.id }
        mesh.renderOrder = 1
        const labelMaterial = new THREE.SpriteMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: true,
          toneMapped: false,
        })
        const labelSprite = new THREE.Sprite(labelMaterial)
        labelSprite.renderOrder = 2
        const labelTexture = new THREE.CanvasTexture()
        this.nodesGroup.add(mesh, labelSprite)
        visual = {
          mesh,
          material,
          primitive: node.primitive,
          theme: node.theme ?? 'blue',
          opacity,
          labelSprite,
          labelMaterial,
          labelTexture,
          label: '',
          labelAspect: 2,
          source: node,
        }
        this.nodeVisuals.set(node.id, visual)
      }
      if (visual.primitive !== node.primitive) {
        visual.mesh.geometry = this.nodeGeometry(node.primitive)
        visual.primitive = node.primitive
      }
      if (visual.theme !== (node.theme ?? 'blue')) {
        const color = flow3dNodeColor(node.theme)
        visual.material.color.set(color)
        visual.material.emissive.set(color)
        visual.theme = node.theme ?? 'blue'
      }
      if (Math.abs(visual.opacity - opacity) > 1e-3) {
        visual.material.opacity = opacity
        visual.material.depthWrite = opacity >= 0.98
        visual.opacity = opacity
      }
      if (visual.label !== node.label) {
        const nextLabel = createNodeLabelTexture(node.label, this.maxAnisotropy)
        visual.labelTexture.dispose()
        visual.labelTexture = nextLabel.texture
        visual.labelMaterial.map = nextLabel.texture
        visual.labelMaterial.needsUpdate = true
        visual.label = node.label
        visual.labelAspect = nextLabel.aspect
      }
      const spriteSize = this.labelSpriteSize(node, visual.labelAspect)
      visual.labelSprite.scale.set(spriteSize[0], spriteSize[1], 1)
      visual.labelSprite.position.set(node.x, node.y, node.z)
      visual.mesh.position.set(node.x, node.y, node.z)
      visual.mesh.scale.set(node.width, node.height, node.depth)
      visual.mesh.visible = true
      visual.labelSprite.visible = true
      visual.source = node
    }
    for (const [id, visual] of this.nodeVisuals) {
      if (seen.has(id)) continue
      this.nodesGroup.remove(visual.mesh)
      this.nodesGroup.remove(visual.labelSprite)
      visual.material.dispose()
      visual.labelMaterial.dispose()
      visual.labelTexture.dispose()
      this.nodeVisuals.delete(id)
    }
  }

  private syncFrames(state: Flow3DState, force = false) {
    const seen = new Set<string>()
    for (const frame of state.frames) {
      seen.add(frame.id)
      let visual = this.frameVisuals.get(frame.id)
      if (visual && !force && visual.source === frame) continue
      if (!visual) {
        const material = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.85 })
        const boxGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1))
        const lines = new THREE.LineSegments(boxGeometry, material)
        const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
        const hit = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), hitMaterial)
        hit.userData = { kind: 'frame', id: frame.id }
        const labelMaterial = new THREE.SpriteMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: true,
          toneMapped: false,
        })
        const labelSprite = new THREE.Sprite(labelMaterial)
        labelSprite.renderOrder = 4
        const labelTexture = new THREE.CanvasTexture()
        this.framesGroup.add(lines, hit, labelSprite)
        visual = {
          visual: lines,
          hit,
          material,
          labelSprite,
          labelMaterial,
          labelTexture,
          labelText: '',
          labelAspect: 2,
          source: frame,
        }
        this.frameVisuals.set(frame.id, visual)
      }
      if (visual.labelText !== frame.title) {
        const nextLabel = createNodeLabelTexture(frame.title || ' ', this.maxAnisotropy)
        visual.labelTexture.dispose()
        visual.labelTexture = nextLabel.texture
        visual.labelMaterial.map = nextLabel.texture
        visual.labelMaterial.needsUpdate = true
        visual.labelText = frame.title
        visual.labelAspect = nextLabel.aspect
      }
      const labelHeight = 0.36
      visual.labelSprite.scale.set(labelHeight * visual.labelAspect, labelHeight, 1)
      visual.labelSprite.position.set(
        frame.x,
        frame.y + frame.height / 2 + 0.28,
        frame.z,
      )
      visual.labelSprite.visible = Boolean(frame.title.trim())
      visual.visual.position.set(frame.x, frame.y, frame.z)
      visual.visual.scale.set(frame.width, frame.height, frame.depth)
      visual.hit.position.set(frame.x, frame.y, frame.z)
      visual.hit.scale.set(frame.width, frame.height, frame.depth)
      visual.source = frame
    }
    for (const [id, visual] of this.frameVisuals) {
      if (seen.has(id)) continue
      this.framesGroup.remove(visual.visual)
      this.framesGroup.remove(visual.hit)
      this.framesGroup.remove(visual.labelSprite)
      visual.visual.geometry.dispose()
      visual.hit.geometry.dispose()
      visual.material.dispose()
      visual.labelMaterial.dispose()
      visual.labelTexture.dispose()
      ;(visual.hit.material as THREE.Material).dispose()
      this.frameVisuals.delete(id)
    }
  }

  private nodesGeometrySignature(nodes: Flow3DNode[]): string {
    return nodes
      .map(
        (node) =>
          `${node.id}:${node.x.toFixed(3)},${node.y.toFixed(3)},${node.z.toFixed(3)},${node.width.toFixed(3)},${node.height.toFixed(3)},${node.depth.toFixed(3)}`,
      )
      .join('|')
  }

  private clearEdgeContent(visual: EdgeVisual) {
    visual.mesh.geometry.dispose()
    if (visual.flowMesh) {
      visual.mesh.remove(visual.flowMesh)
      visual.flowMesh.geometry.dispose()
    }
    visual.flowMaterial?.dispose()
    visual.flowTexture?.dispose()
    visual.flowMesh = null
    visual.flowMaterial = null
    visual.flowTexture = null
  }

  private applyEdgeColor(visual: EdgeVisual, edge: Flow3DEdge) {
    const color = flow3dEdgeColor(edge.type)
    visual.material.color.set(color)
    visual.material.emissive.set(color)
    if (visual.flowMaterial) {
      visual.flowMaterial.color
        .set(color)
        .lerp(new THREE.Color(0xffffff), 0.35)
      visual.flowMaterial.opacity = edge.edgeShape === 'pipe' ? 0.9 : 0.8
    }
  }

  private clearEdgeLabel(visual: EdgeVisual) {
    if (visual.labelSprite) {
      this.edgesGroup.remove(visual.labelSprite)
    }
    visual.labelMaterial?.dispose()
    visual.labelTexture?.dispose()
    visual.labelSprite = null
    visual.labelMaterial = null
    visual.labelTexture = null
    visual.labelText = ''
    visual.labelT = 0.5
  }

  private ensureEdgeLabel(visual: EdgeVisual): THREE.Sprite {
    if (!visual.labelSprite) {
      const material = new THREE.SpriteMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
      })
      const sprite = new THREE.Sprite(material)
      sprite.renderOrder = 4
      this.edgesGroup.add(sprite)
      visual.labelSprite = sprite
      visual.labelMaterial = material
    }
    return visual.labelSprite!
  }

  private syncEdgeLabel(visual: EdgeVisual, edge: Flow3DEdge) {
    const text = edge.label?.trim() ?? ''
    const labelT = clampNumber(edge.labelT ?? 0.5, 0, 1)
    if (visual.labelText !== text) {
      visual.labelTexture?.dispose()
      visual.labelTexture = null
      if (text) {
        const sprite = this.ensureEdgeLabel(visual)
        const label = createNodeLabelTexture(text, this.maxAnisotropy)
        visual.labelTexture = label.texture
        visual.labelMaterial!.map = label.texture
        visual.labelMaterial!.needsUpdate = true
        const height = 0.34
        sprite.scale.set(height * label.aspect, height, 1)
      } else if (visual.labelSprite) {
        visual.labelSprite.visible = false
        if (visual.labelMaterial) {
          visual.labelMaterial.map = null
          visual.labelMaterial.needsUpdate = true
        }
      }
      visual.labelText = text
    }
    visual.labelT = labelT
    if (!visual.labelSprite) return
    if (!text || visual.points.length < 2) {
      visual.labelSprite.visible = false
      return
    }
    const point = pointAlongPolyline(visual.points, labelT)
    const offset = edge.edgeShape === 'pipe' ? 0.34 : 0.28
    visual.labelSprite.position.set(point[0], point[1] + offset, point[2])
    visual.labelSprite.visible = true
  }

  private applyEdgeVisual(
    visual: EdgeVisual,
    edge: Flow3DEdge,
    points: Vec3[],
  ) {
    const shape = edge.edgeShape
    const length = Math.max(0.05, polylineLength(points))
    visual.mesh.geometry.dispose()
    if (visual.flowMesh) visual.flowMesh.geometry.dispose()

    if (shape === 'pipe') {
      visual.mesh.geometry = createPipeGeometry(points, PIPE_RADIUS)
    } else {
      const curve = createRoundedCurve(points, LINE_CORNER_RADIUS)
      visual.mesh.geometry = createTubeGeometry(curve, LINE_RADIUS, 8, length)
    }
    visual.material.roughness = shape === 'pipe' ? 0.26 : 0.45
    visual.material.metalness = shape === 'pipe' ? 0.64 : 0.18
    visual.mesh.userData = { kind: 'edge', id: edge.id, edgeShape: shape }

    if (!visual.flowMesh) {
      const flowTexture = createFlowTexture(this.maxAnisotropy)
      const flowMaterial = new THREE.MeshBasicMaterial({
        map: flowTexture,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
      const flowMesh = new THREE.Mesh(new THREE.BufferGeometry(), flowMaterial)
      flowMesh.renderOrder = 3
      flowMesh.userData = { kind: 'edge-flow' }
      visual.mesh.add(flowMesh)
      visual.flowMesh = flowMesh
      visual.flowMaterial = flowMaterial
      visual.flowTexture = flowTexture
    }

    const flowCurve =
      shape === 'pipe'
        ? createPolylineCurve(points)
        : createRoundedCurve(points, LINE_CORNER_RADIUS)
    const flowGeometry = createTubeGeometry(
      flowCurve,
      shape === 'pipe' ? PIPE_FLOW_RADIUS : LINE_FLOW_RADIUS,
      shape === 'pipe' ? 14 : 8,
      length,
    )
    visual.flowMesh!.geometry = flowGeometry
    const repeat = Math.max(1, Math.round(length / FLOW_TILE_SPACING))
    visual.flowTexture!.repeat.set(repeat, shape === 'pipe' ? 4 : 2)
    this.applyEdgeColor(visual, edge)
    visual.flowSpacing = length / repeat
    visual.points = points
    visual.edgeShape = shape
    visual.colorType = edge.type
    this.syncEdgeLabel(visual, edge)
  }

  private syncEdges(state: Flow3DState, force = false) {
    const seen = new Set<string>()
    const nodeSignature = this.nodesGeometrySignature(state.nodes)
    const gridSignature = `${state.grid.unit}|${state.grid.max[0]},${state.grid.max[1]},${state.grid.max[2]}`
    for (const edge of state.edges) {
      seen.add(edge.id)
      let visual = this.edgeVisuals.get(edge.id)
      if (!visual) {
        const color = flow3dEdgeColor(edge.type)
        const material = new THREE.MeshStandardMaterial({
          color,
          roughness: 0.45,
          metalness: 0.3,
          emissive: new THREE.Color(color),
          emissiveIntensity: 0,
        })
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material)
        mesh.userData = { kind: 'edge', id: edge.id, edgeShape: edge.edgeShape }
        this.edgesGroup.add(mesh)
        visual = {
          mesh,
          material,
          points: [],
          routeSignature: '',
          colorType: edge.type,
          edgeShape: edge.edgeShape,
          flowMesh: null,
          flowMaterial: null,
          flowTexture: null,
          flowSpacing: FLOW_TILE_SPACING,
          labelSprite: null,
          labelMaterial: null,
          labelTexture: null,
          labelText: '',
          labelT: 0.5,
        }
        this.edgeVisuals.set(edge.id, visual)
      }
      const waypoints = edge.waypoints?.length ? JSON.stringify(edge.waypoints) : ''
      const routeSignature = `${edge.id}|${edge.source}|${edge.sourceHandle ?? ''}|${edge.target}|${edge.targetHandle ?? ''}|${edge.edgeShape}|${waypoints}|${gridSignature}|${nodeSignature}`
      if (force || visual.routeSignature !== routeSignature) {
        const path = buildEdgePath(edge, state.nodes, state.grid)
        if (!path || path.points.length < 2) {
          visual.points = []
          visual.mesh.visible = false
        } else {
          this.applyEdgeVisual(visual, edge, path.points)
          visual.mesh.visible = true
        }
        visual.routeSignature = routeSignature
      } else if (visual.colorType !== edge.type) {
        this.applyEdgeColor(visual, edge)
        visual.colorType = edge.type
      }
      this.syncEdgeLabel(visual, edge)
      if (visual.points.length >= 2) visual.mesh.visible = true
    }
    for (const [id, visual] of this.edgeVisuals) {
      if (seen.has(id)) continue
      this.edgesGroup.remove(visual.mesh)
      this.clearEdgeLabel(visual)
      this.clearEdgeContent(visual)
      visual.material.dispose()
      this.edgeVisuals.delete(id)
    }
  }

  private updateSelectionVisuals(state: Flow3DState) {
    const selected = state.selected
    for (const [id, visual] of this.nodeVisuals) {
      const isSelected = selected?.kind === 'node' && selected.id === id
      const isHovered = this.hoveredNodeId === id
      visual.material.emissiveIntensity = isSelected
        ? SELECTED_EMISSIVE
        : isHovered
          ? HOVER_EMISSIVE
          : 0
    }
    for (const [id, visual] of this.edgeVisuals) {
      const isSelected = selected?.kind === 'edge' && selected.id === id
      const isHovered = this.hoveredEdgeId === id
      visual.material.emissiveIntensity = isSelected
        ? SELECTED_EMISSIVE
        : isHovered
          ? HOVER_EMISSIVE
          : 0
      if (visual.flowMaterial) {
        visual.flowMaterial.opacity = isSelected
          ? 1
          : visual.edgeShape === 'pipe'
            ? 0.88
            : 0.78
      }
    }
    for (const [id, visual] of this.frameVisuals) {
      const isSelected = selected?.kind === 'frame' && selected.id === id
      const isHovered = this.hoveredFrameId === id
      visual.material.color.set(
        isSelected ? 0x60a5fa : isHovered ? 0x93c5fd : 0x64748b,
      )
      visual.material.opacity = isSelected ? 1 : 0.85
    }
  }

  private ensurePortPool(): void {
    while (this.portPool.length < 6) {
      const mesh = new THREE.Mesh(this.portGeometry, this.portMaterial)
      mesh.userData = { kind: 'port' }
      mesh.visible = false
      this.portsGroup.add(mesh)
      this.portPool.push(mesh)
    }
  }

  private updatePortVisuals(state: Flow3DState) {
    const selected = state.selected
    let node: Flow3DNode | undefined
    let faces: Flow3DFace[] = []
    if (!state.readOnly && !state.resizeEnabled) {
      const targetNodeId =
        this.hoveredNodeId ??
        (selected?.kind === 'node' ? selected.id : null)
      if (targetNodeId) {
        node = state.nodes.find((item) => item.id === targetNodeId)
        if (node) {
          const configured = node.ports
          faces = configured?.length
            ? configured.map((port) => port.face)
            : RESIZE_FACES
        }
      }
    }
    if (!node || !faces.length) {
      for (const mesh of this.portPool) mesh.visible = false
      return
    }
    this.ensurePortPool()
    for (let index = 0; index < this.portPool.length; index += 1) {
      const mesh = this.portPool[index]!
      if (index >= faces.length) {
        mesh.visible = false
        continue
      }
      const face = faces[index]!
      const point = portPoint(node, face)
      const isHoveredPort =
        this.hoveredPort?.nodeId === node.id && this.hoveredPort.face === face
      mesh.position.set(...point)
      mesh.scale.setScalar(isHoveredPort ? 0.16 : 0.11)
      mesh.material = isHoveredPort ? this.portHoverMaterial : this.portMaterial
      mesh.userData = { kind: 'port', nodeId: node.id, face }
      mesh.visible = true
    }
  }

  private updateWaypointVisuals(state: Flow3DState) {
    for (const mesh of this.waypointMeshes) {
      this.waypointsGroup.remove(mesh)
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    }
    this.waypointMeshes.length = 0
    if (state.readOnly) return
    const selected = state.selected
    if (selected?.kind !== 'edge') return
    const edge = state.edges.find((item) => item.id === selected.id)
    if (!edge || edge.edgeShape !== 'pipe' || !edge.waypoints?.length) return
    edge.waypoints.forEach((point, index) => {
      const isSelected =
        state.selectedWaypoint?.edgeId === edge.id && state.selectedWaypoint.index === index
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.16, 0),
        new THREE.MeshStandardMaterial({
          color: isSelected ? 0xf59e0b : 0xf8fafc,
          emissive: isSelected ? 0xf59e0b : 0x64748b,
          emissiveIntensity: 0.45,
          roughness: 0.4,
        }),
      )
      mesh.position.set(...point)
      mesh.userData = { kind: 'waypoint', edgeId: edge.id, index }
      this.waypointsGroup.add(mesh)
      this.waypointMeshes.push(mesh)
    })
  }

  private ensureResizeHandles(): void {
    if (!this.resizeCornerHandles.length) {
      for (let index = 0; index < 8; index += 1) {
        const mesh = new THREE.Mesh(this.resizeCornerGeometry, this.resizeNormalMaterial)
        mesh.visible = false
        mesh.renderOrder = 4
        this.resizeGroup.add(mesh)
        this.resizeCornerHandles.push(mesh)
      }
    }
    if (!this.resizeFaceHandles.length) {
      for (let index = 0; index < 6; index += 1) {
        const mesh = new THREE.Mesh(this.resizeFaceGeometry, this.resizeNormalMaterial)
        mesh.visible = false
        mesh.renderOrder = 4
        this.resizeGroup.add(mesh)
        this.resizeFaceHandles.push(mesh)
      }
    }
    if (!this.resizePlaneHighlight) {
      const mesh = new THREE.Mesh(this.resizePlaneGeometry, this.resizeHighlightMaterial)
      mesh.visible = false
      mesh.renderOrder = 5
      this.resizeGroup.add(mesh)
      this.resizePlaneHighlight = mesh
    }
    if (!this.resizeCircleHighlight) {
      const mesh = new THREE.Mesh(this.resizeCircleGeometry, this.resizeHighlightMaterial)
      mesh.visible = false
      mesh.renderOrder = 5
      this.resizeGroup.add(mesh)
      this.resizeCircleHighlight = mesh
    }
  }

  private hideResizeVisuals(): void {
    for (const mesh of this.resizeCornerHandles) mesh.visible = false
    for (const mesh of this.resizeFaceHandles) mesh.visible = false
    if (this.resizePlaneHighlight) this.resizePlaneHighlight.visible = false
    if (this.resizeCircleHighlight) this.resizeCircleHighlight.visible = false
    this.resizeHandleSpecs.clear()
  }

  private resizeTargetNode(state: Flow3DState): Flow3DNode | null {
    if (!state.resizeEnabled || state.readOnly) return null
    if (this.resizeHoverNodeId) {
      const hovered = state.nodes.find((node) => node.id === this.resizeHoverNodeId)
      if (hovered && isResizablePrimitive(hovered.primitive)) return hovered
    }
    if (state.selected?.kind === 'node') {
      const selectedId = state.selected.id
      const selected = state.nodes.find((node) => node.id === selectedId)
      if (selected && isResizablePrimitive(selected.primitive)) return selected
    }
    return null
  }

  private rebuildResizeHandlePool(node: Flow3DNode): void {
    this.resizeHandleSpecs.clear()
    const isBox = node.primitive === 'box' || node.primitive === 'roundedBox'
    const isCylinder = node.primitive === 'cylinder'
    const corners = isBox ? RESIZE_CORNERS : []
    this.resizeCornerHandles.forEach((mesh, index) => {
      const signs = corners[index]
      if (!signs) {
        mesh.visible = false
        return
      }
      const spec: ResizeHandleSpec = { kind: 'corner', nodeId: node.id, signs }
      this.resizeHandleSpecs.set(mesh, spec)
      mesh.visible = true
    })
    const faces: Flow3DFace[] = isCylinder ? ['+y', '-y'] : isBox ? RESIZE_FACES : []
    this.resizeFaceHandles.forEach((mesh, index) => {
      const face = faces[index]
      if (!face) {
        mesh.visible = false
        return
      }
      const spec: ResizeHandleSpec = { kind: 'face', nodeId: node.id, face }
      this.resizeHandleSpecs.set(mesh, spec)
      mesh.visible = true
    })
  }

  private positionResizeHandles(node: Flow3DNode): void {
    const isCylinder = node.primitive === 'cylinder'
    this.resizeCornerHandles.forEach((mesh) => {
      const spec = this.resizeHandleSpecs.get(mesh)
      if (!spec || spec.kind !== 'corner') {
        mesh.visible = false
        return
      }
      const signs = spec.signs
      mesh.position.set(
        node.x + signs.x * node.width / 2,
        node.y + signs.y * node.height / 2,
        node.z + signs.z * node.depth / 2,
      )
      const hovered = sameResizeSpec(spec, this.resizeHoveredHandle)
      mesh.material = hovered ? this.resizeHoverMaterial : this.resizeNormalMaterial
      mesh.scale.setScalar(hovered ? 1.35 : 1)
      mesh.visible = true
    })
    this.resizeFaceHandles.forEach((mesh) => {
      const spec = this.resizeHandleSpecs.get(mesh)
      if (!spec || spec.kind !== 'face') {
        mesh.visible = false
        return
      }
      const normal = faceVector(spec.face)
      const center = portPoint(node, spec.face)
      mesh.position.set(
        center[0] + normal[0] * 0.045,
        center[1] + normal[1] * 0.045,
        center[2] + normal[2] * 0.045,
      )
      const hovered = sameResizeSpec(spec, this.resizeHoveredHandle)
      mesh.material = hovered ? this.resizeHoverMaterial : this.resizeNormalMaterial
      mesh.scale.setScalar(hovered ? 1.3 : 1)
      mesh.visible = true
    })

    const highlightFace = this.resizeHighlightFace
    let showPlane = false
    let showCircle = false
    if (highlightFace) {
      if (isCylinder) {
        showCircle = highlightFace === '+y' || highlightFace === '-y'
      } else {
        showPlane = true
      }
    }
    if (this.resizePlaneHighlight) {
      this.resizePlaneHighlight.visible = showPlane
      if (showPlane) {
        const normal = faceVector(highlightFace!)
        const center = portPoint(node, highlightFace!)
        this.resizePlaneHighlight.position.set(
          center[0] + normal[0] * 0.02,
          center[1] + normal[1] * 0.02,
          center[2] + normal[2] * 0.02,
        )
        if (highlightFace === '+x' || highlightFace === '-x') {
          this.resizePlaneHighlight.rotation.set(0, highlightFace === '+x' ? Math.PI / 2 : -Math.PI / 2, 0)
          this.resizePlaneHighlight.scale.set(node.depth * 0.96, node.height * 0.96, 1)
        } else if (highlightFace === '+y' || highlightFace === '-y') {
          this.resizePlaneHighlight.rotation.set(highlightFace === '+y' ? -Math.PI / 2 : Math.PI / 2, 0, 0)
          this.resizePlaneHighlight.scale.set(node.width * 0.96, node.depth * 0.96, 1)
        } else {
          this.resizePlaneHighlight.rotation.set(0, highlightFace === '+z' ? 0 : Math.PI, 0)
          this.resizePlaneHighlight.scale.set(node.width * 0.96, node.height * 0.96, 1)
        }
      }
    }
    if (this.resizeCircleHighlight) {
      this.resizeCircleHighlight.visible = showCircle
      if (showCircle) {
        const normal = faceVector(highlightFace!)
        const center = portPoint(node, highlightFace!)
        this.resizeCircleHighlight.position.set(
          center[0] + normal[0] * 0.02,
          center[1] + normal[1] * 0.02,
          center[2] + normal[2] * 0.02,
        )
        this.resizeCircleHighlight.rotation.set(-Math.PI / 2, 0, 0)
        this.resizeCircleHighlight.scale.set(node.width * 0.96, node.depth * 0.96, 1)
      }
    }
  }

  private syncResizeHandles(state: Flow3DState) {
    const target = this.resizeTargetNode(state)
    if (!target) {
      this.resizeHandleNodeId = null
      this.resizeHandlePrimitive = null
      this.hideResizeVisuals()
      if (!state.resizeEnabled || state.readOnly) {
        this.resizeHoverNodeId = null
        this.resizeHoveredHandle = null
        this.resizeHighlightFace = null
      }
      return
    }
    this.ensureResizeHandles()
    if (
      this.resizeHandleNodeId !== target.id ||
      this.resizeHandlePrimitive !== target.primitive
    ) {
      this.resizeHandleNodeId = target.id
      this.resizeHandlePrimitive = target.primitive
      this.rebuildResizeHandlePool(target)
    }
    if (this.resizeHoveredHandle && this.resizeHoveredHandle.nodeId !== target.id) {
      this.resizeHoveredHandle = null
      this.resizeHighlightFace = null
    }
    if (
      this.resizeHoveredHandle?.kind === 'corner' &&
      target.primitive === 'cylinder'
    ) {
      this.resizeHoveredHandle = null
      this.resizeHighlightFace = null
    }
    if (
      this.resizeHoveredHandle?.kind === 'face' &&
      target.primitive === 'cylinder' &&
      this.resizeHoveredHandle.face !== '+y' &&
      this.resizeHoveredHandle.face !== '-y'
    ) {
      this.resizeHoveredHandle = null
      this.resizeHighlightFace = null
    }
    this.positionResizeHandles(target)
  }

  private pickResizeHandle(): ResizeHandleSpec | null {
    const meshes: THREE.Mesh[] = []
    for (const [mesh] of this.resizeHandleSpecs) {
      if (mesh.visible) meshes.push(mesh)
    }
    if (!meshes.length) return null
    const hits = this.raycaster.intersectObjects(meshes, false)
    for (const hit of hits) {
      const spec = this.resizeHandleSpecs.get(hit.object as THREE.Mesh)
      if (!spec) continue
      const visual = this.nodeVisuals.get(spec.nodeId)
      if (visual) {
        const nodeHits = this.raycaster.intersectObject(visual.mesh, false)
        if (nodeHits[0] && hit.distance > nodeHits[0].distance + 0.2) continue
      }
      return spec
    }
    return null
  }

  private worldToClient(point: Vec3): { x: number; y: number } {
    const projected = new THREE.Vector3(point[0], point[1], point[2]).project(this.camera)
    const rect = this.renderer.domElement.getBoundingClientRect()
    return {
      x: rect.left + (projected.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-projected.y * 0.5 + 0.5) * rect.height,
    }
  }

  private worldUnitsPerPixel(point: Vec3): number {
    const distance = this.camera.position.distanceTo(new THREE.Vector3(...point))
    const rect = this.renderer.domElement.getBoundingClientRect()
    const fovFactor = 2 * Math.tan((this.camera.fov * Math.PI) / 360)
    return (distance * fovFactor) / Math.max(1, rect.height)
  }

  private closestAxisParameter(
    ray: THREE.Ray,
    origin: Vec3,
    axis: Vec3,
  ): number {
    const wx = origin[0] - ray.origin.x
    const wy = origin[1] - ray.origin.y
    const wz = origin[2] - ray.origin.z
    const d = axis[0] * wx + axis[1] * wy + axis[2] * wz
    const e = ray.direction.x * wx + ray.direction.y * wy + ray.direction.z * wz
    const b = axis[0] * ray.direction.x + axis[1] * ray.direction.y + axis[2] * ray.direction.z
    const denom = 1 - b * b
    if (Math.abs(denom) < 1e-4) return Number.NaN
    return (b * e - d) / denom
  }

  private buildCylinderScreenMapping(faceCenter: Vec3): {
    axisDir: { x: number; y: number }
    axisScale: number
    diameterDir: { x: number; y: number }
    diameterScale: number
  } {
    this.camera.updateMatrixWorld()
    const centerClient = this.worldToClient(faceCenter)
    const axisPoint = this.worldToClient([faceCenter[0], faceCenter[1] + 1, faceCenter[2]])
    let axisDx = axisPoint.x - centerClient.x
    let axisDy = axisPoint.y - centerClient.y
    let axisScale = Math.hypot(axisDx, axisDy)
    if (axisScale < 0.5) {
      axisDx = 0
      axisDy = -1
      axisScale = 1
    }
    const axisDir = { x: axisDx / axisScale, y: axisDy / axisScale }

    this.camera.updateMatrixWorld()
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0)
    right.y = 0
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
    right.normalize()
    const diameterPoint = this.worldToClient([
      faceCenter[0] + right.x,
      faceCenter[1],
      faceCenter[2] + right.z,
    ])
    let diameterDx = diameterPoint.x - centerClient.x
    let diameterDy = diameterPoint.y - centerClient.y
    let diameterScale = Math.hypot(diameterDx, diameterDy)
    if (diameterScale < 0.5) {
      diameterDx = -axisDir.y
      diameterDy = axisDir.x
      diameterScale = axisScale
    }
    return {
      axisDir,
      axisScale,
      diameterDir: { x: diameterDx / diameterScale, y: diameterDy / diameterScale },
      diameterScale: Math.max(0.5, diameterScale),
    }
  }

  private resizeCursorForFace(face: Flow3DFace, primitive: Flow3DPrimitive): string {
    if (primitive === 'cylinder') return 'move'
    return faceAxis(face) === 'y' ? 'ns-resize' : 'ew-resize'
  }

  private boxFaceFromPoint(node: Flow3DNode, point: Vec3): Flow3DFace {
    const nx = (point[0] - node.x) / Math.max(0.0001, node.width / 2)
    const ny = (point[1] - node.y) / Math.max(0.0001, node.height / 2)
    const nz = (point[2] - node.z) / Math.max(0.0001, node.depth / 2)
    const ax = Math.abs(nx)
    const ay = Math.abs(ny)
    const az = Math.abs(nz)
    if (ax >= ay && ax >= az) return nx >= 0 ? '+x' : '-x'
    if (ay >= az) return ny >= 0 ? '+y' : '-y'
    return nz >= 0 ? '+z' : '-z'
  }

  private cylinderCapFaceFromPoint(node: Flow3DNode, point: Vec3): Flow3DFace | null {
    const half = node.height / 2
    const epsilon = Math.min(0.03, Math.max(0.005, half * 0.03))
    if (point[1] >= node.y + half - epsilon) return '+y'
    if (point[1] <= node.y - half + epsilon) return '-y'
    return null
  }

  private resizeFaceForHit(node: Flow3DNode, point: Vec3): Flow3DFace | null {
    if (node.primitive === 'cylinder') return this.cylinderCapFaceFromPoint(node, point)
    if (node.primitive === 'box' || node.primitive === 'roundedBox') {
      return this.boxFaceFromPoint(node, point)
    }
    return null
  }

  private handleResizeHover(state: Flow3DState, event: PointerEvent): boolean {
    const handleHit = this.pickResizeHandle()
    if (handleHit) {
      const node = state.nodes.find((item) => item.id === handleHit.nodeId)
      if (node) {
        const cursor =
          handleHit.kind === 'corner'
            ? 'nwse-resize'
            : this.resizeCursorForFace(handleHit.face, node.primitive)
        const unchanged =
          this.resizeHoverNodeId === node.id &&
          this.resizeHandleNodeId === node.id &&
          sameResizeSpec(this.resizeHoveredHandle, handleHit) &&
          this.hoveredNodeId === node.id &&
          !this.hoveredEdgeId &&
          !this.hoveredFrameId &&
          !this.hoveredPort
        if (unchanged) {
          this.renderer.domElement.style.cursor = cursor
          return true
        }
        this.resizeHoverNodeId = node.id
        this.resizeHoveredHandle = handleHit
        this.resizeHighlightFace = handleHit.kind === 'face' ? handleHit.face : null
        this.hoveredNodeId = node.id
        this.hoveredEdgeId = null
        this.hoveredFrameId = null
        this.hoveredPort = null
        this.syncResizeHandles(state)
        this.updateSelectionVisuals(state)
        this.renderer.domElement.style.cursor = cursor
        return true
      }
    }
    const nodeHit = this.pickNode()
    if (nodeHit) {
      const node = state.nodes.find((item) => item.id === nodeHit.id)
      if (node && isResizablePrimitive(node.primitive)) {
        const face = this.resizeFaceForHit(node, nodeHit.point)
        const faceSpec: ResizeHandleSpec | null = face
          ? { kind: 'face', nodeId: node.id, face }
          : null
        const cursor = face ? this.resizeCursorForFace(face, node.primitive) : 'pointer'
        const unchanged =
          this.resizeHoverNodeId === node.id &&
          this.resizeHandleNodeId === node.id &&
          sameResizeSpec(this.resizeHoveredHandle, faceSpec) &&
          this.resizeHighlightFace === face &&
          this.hoveredNodeId === node.id &&
          !this.hoveredEdgeId &&
          !this.hoveredFrameId &&
          !this.hoveredPort
        if (unchanged) {
          this.renderer.domElement.style.cursor = cursor
          return true
        }
        this.resizeHoverNodeId = node.id
        this.resizeHoveredHandle = faceSpec
        this.resizeHighlightFace = face
        this.hoveredNodeId = node.id
        this.hoveredEdgeId = null
        this.hoveredFrameId = null
        this.hoveredPort = null
        this.syncResizeHandles(state)
        this.updateSelectionVisuals(state)
        this.renderer.domElement.style.cursor = cursor
        return true
      }
    }
    this.resizeHoverNodeId = null
    this.resizeHoveredHandle = null
    this.resizeHighlightFace = null
    this.syncResizeHandles(state)
    this.updateSelectionVisuals(state)
    void event
    return false
  }

  private beginResizeDrag(
    node: Flow3DNode,
    spec: ResizeHandleSpec,
    event: PointerEvent,
  ): void {
    const anchor = buildResizeAnchor(
      node,
      spec.kind === 'corner'
        ? { kind: 'corner', signs: spec.signs }
        : { kind: 'face', face: spec.face },
    )
    const startSize: Vec3 = [node.width, node.height, node.depth]
    const startPosition: Vec3 = [node.x, node.y, node.z]
    const drag: ActiveResizeDrag = {
      kind: 'resize',
      nodeId: node.id,
      spec,
      anchor,
      startNode: node,
      startSize,
      startPosition,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      lastPosition: startPosition,
      lastSize: startSize,
      lineOrigin: null,
      axisVector: null,
      startAxisT: 0,
      cornerPoint: null,
      planeNormal: null,
      signs: null,
      screenAxisDir: null,
      screenAxisScale: 1,
      screenDiameterDir: null,
      screenDiameterScale: 1,
      cylinderFaceSignY: 1,
    }
    if (spec.kind === 'corner') {
      drag.signs = spec.signs
      drag.cornerPoint = [
        node.x + spec.signs.x * node.width / 2,
        node.y + spec.signs.y * node.height / 2,
        node.z + spec.signs.z * node.depth / 2,
      ]
      const direction = new THREE.Vector3()
      this.camera.getWorldDirection(direction)
      direction.normalize()
      drag.planeNormal = toVec3(direction)
    } else if (node.primitive === 'cylinder') {
      const faceCenter = portPoint(node, spec.face)
      drag.cylinderFaceSignY = faceSign(spec.face)
      const mapping = this.buildCylinderScreenMapping(faceCenter)
      drag.screenAxisDir = mapping.axisDir
      drag.screenAxisScale = mapping.axisScale
      drag.screenDiameterDir = mapping.diameterDir
      drag.screenDiameterScale = mapping.diameterScale
    } else {
      const axis = faceAxis(spec.face)
      const faceCenter = portPoint(node, spec.face)
      const axisVec = axisVector(axis)
      drag.lineOrigin = faceCenter
      drag.axisVector = axisVec
      drag.startAxisT = this.closestAxisParameter(this.raycaster.ray, faceCenter, axisVec)
    }
    this.resizeHoverNodeId = node.id
    this.resizeHoveredHandle = spec
    this.resizeHighlightFace = spec.kind === 'face' ? spec.face : null
    this.hoveredNodeId = node.id
    this.hoveredEdgeId = null
    this.hoveredFrameId = null
    this.hoveredPort = null
    this.controls.enabled = false
    this.ignoreNextClick = true
    this.activeDrag = drag
    if (this.state) {
      this.syncResizeHandles(this.state)
      this.updateSelectionVisuals(this.state)
    }
    this.renderer.domElement.style.cursor = 'grabbing'
  }

  private previewNodeResizeGeometry(
    node: Flow3DNode,
    position: Vec3,
    size: Vec3,
  ): void {
    const visual = this.nodeVisuals.get(node.id)
    if (!visual) return
    const previewNode: Flow3DNode = {
      ...node,
      x: position[0],
      y: position[1],
      z: position[2],
      width: size[0],
      height: size[1],
      depth: size[2],
    }
    visual.mesh.position.set(...position)
    visual.mesh.scale.set(...size)
    const spriteSize = this.labelSpriteSize(previewNode, visual.labelAspect)
    visual.labelSprite.scale.set(spriteSize[0], spriteSize[1], 1)
    visual.labelSprite.position.set(...position)
    if (this.resizeHandleNodeId === node.id) {
      this.positionResizeHandles(previewNode)
    }
  }

  private handleResizeDragMove(event: PointerEvent, drag: ActiveResizeDrag): void {
    const state = this.state
    if (!state) return
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 2) return
      drag.moved = true
    }
    const desired: Vec3 = [...drag.startSize]
    if (drag.spec.kind === 'corner') {
      if (
        drag.cornerPoint &&
        drag.planeNormal &&
        drag.signs
      ) {
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
          new THREE.Vector3(...drag.planeNormal),
          new THREE.Vector3(...drag.cornerPoint),
        )
        const target = new THREE.Vector3()
        if (!this.raycaster.ray.intersectPlane(plane, target)) return
        const delta: Vec3 = [
          target.x - drag.cornerPoint[0],
          target.y - drag.cornerPoint[1],
          target.z - drag.cornerPoint[2],
        ]
        desired[0] = drag.startSize[0] + drag.signs.x * delta[0]
        desired[1] = drag.startSize[1] + drag.signs.y * delta[1]
        desired[2] = drag.startSize[2] + drag.signs.z * delta[2]
      }
    } else if (drag.startNode.primitive === 'cylinder') {
      if (
        drag.screenAxisDir &&
        drag.screenDiameterDir
      ) {
        const dx = event.clientX - drag.startX
        const dy = event.clientY - drag.startY
        const heightDelta =
          (dx * drag.screenAxisDir.x + dy * drag.screenAxisDir.y) /
          Math.max(0.5, drag.screenAxisScale)
        const diameterDelta =
          (dx * drag.screenDiameterDir.x + dy * drag.screenDiameterDir.y) /
          Math.max(0.5, drag.screenDiameterScale)
        const height = drag.startSize[1] + drag.cylinderFaceSignY * heightDelta
        const diameter = drag.startSize[0] + 2 * diameterDelta
        desired[0] = diameter
        desired[1] = height
        desired[2] = diameter
      }
    } else if (
      drag.spec.kind === 'face' &&
      drag.axisVector &&
      drag.lineOrigin
    ) {
      const axis = faceAxis(drag.spec.face)
      const index = axisIndex(axis)
      const direction = faceSign(drag.spec.face)
      const b = Math.abs(
        drag.axisVector[0] * this.raycaster.ray.direction.x +
          drag.axisVector[1] * this.raycaster.ray.direction.y +
          drag.axisVector[2] * this.raycaster.ray.direction.z,
      )
      let delta: number
      if (b < 0.985) {
        const parameter = this.closestAxisParameter(
          this.raycaster.ray,
          drag.lineOrigin,
          drag.axisVector,
        )
        if (!Number.isFinite(parameter)) return
        delta = parameter - drag.startAxisT
      } else {
        const unitsPerPixel = this.worldUnitsPerPixel(drag.lineOrigin)
        delta = -(event.clientY - drag.startY) * unitsPerPixel
      }
      desired[index] = drag.startSize[index] + direction * delta
    }

    const others = state.nodes.filter((node) => node.id !== drag.nodeId)
    const resolved = resolveAnchoredResize(
      drag.startNode,
      desired,
      drag.anchor,
      others,
      state.grid,
    )
    drag.lastPosition = resolved.position
    drag.lastSize = resolved.size
    this.previewNodeResizeGeometry(drag.startNode, resolved.position, resolved.size)
  }

  private syncTransformControl() {
    const state = this.state
    if (
      !state ||
      state.readOnly ||
      state.resizeEnabled ||
      state.selected?.kind !== 'node' ||
      (!state.moveEnabled && !state.scaleEnabled)
    ) {
      this.transformControls.detach()
      return
    }
    const visual = this.nodeVisuals.get(state.selected.id)
    if (!visual) {
      this.transformControls.detach()
      return
    }
    this.transformMode = state.moveEnabled ? 'translate' : 'scale'
    this.transformControls.attach(visual.mesh)
    this.transformControls.setMode(this.transformMode)
    this.transformControls.showX = true
    this.transformControls.showY = true
    this.transformControls.showZ = true
  }

  private takeTransformStart() {
    const state = this.state
    const selected = state?.selected
    if (!state || selected?.kind !== 'node') return
    const node = state.nodes.find((item) => item.id === selected.id)
    const visual = this.nodeVisuals.get(selected.id)
    if (!node || !visual) return
    this.transformStart = {
      nodeId: node.id,
      position: [node.x, node.y, node.z],
      size: [node.width, node.height, node.depth],
      primitive: node.primitive,
    }
    this.transformLastLegal = [node.x, node.y, node.z]
  }

  private constrainTransformObject() {
    const start = this.transformStart
    const state = this.state
    const visual = start ? this.nodeVisuals.get(start.nodeId) : null
    if (!start || !state || !visual) return
    const node = state.nodes.find((item) => item.id === start.nodeId)
    if (!node) return

    if (this.transformMode === 'translate') {
      const proposed: Vec3 = [
        snapToGrid(visual.mesh.position.x, state.grid.unit),
        snapToGrid(visual.mesh.position.y, state.grid.unit),
        snapToGrid(visual.mesh.position.z, state.grid.unit),
      ]
      const resolved = resolveNodePosition(
        node,
        this.transformLastLegal ?? start.position,
        proposed,
        state.nodes,
        state.grid,
      )
      visual.mesh.position.set(...resolved)
      this.transformLastLegal = resolved
      return
    }

    // Scale constraints: box is free per-axis; other primitives scale uniformly.
    const rawScale: Vec3 = [
      visual.mesh.scale.x,
      visual.mesh.scale.y,
      visual.mesh.scale.z,
    ]
    if (start.primitive === 'box' || start.primitive === 'roundedBox') {
      const size = clampNodeSize(start.primitive, rawScale, state.grid)
      visual.mesh.scale.set(...size)
    } else {
      const ratios = rawScale.map((value, index) => value / Math.max(0.0001, start.size[index]!))
      let chosen = 1
      for (const ratio of ratios) {
        if (Math.abs(ratio - 1) > Math.abs(chosen - 1)) chosen = ratio
      }
      const factor = Math.max(0.001, chosen)
      const size = clampNodeSize(
        start.primitive,
        start.size.map((value) => value * factor) as Vec3,
        state.grid,
      )
      visual.mesh.scale.set(...size)
    }
  }

  private commitTransform() {
    const start = this.transformStart
    const state = this.state
    const visual = start ? this.nodeVisuals.get(start.nodeId) : null
    this.transformStart = null
    if (!start || !state || !visual) return
    if (this.transformMode === 'translate') {
      const legal = this.transformLastLegal ?? toVec3(visual.mesh.position)
      useFlow3DStore.getState().moveNode(start.nodeId, legal)
    } else {
      useFlow3DStore.getState().resizeNode(start.nodeId, [
        visual.mesh.scale.x,
        visual.mesh.scale.y,
        visual.mesh.scale.z,
      ])
    }
    this.syncState(useFlow3DStore.getState(), true)
  }

  private updateRaycaster(event: PointerEvent | MouseEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    this.pointer.y = -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
  }

  private pickPort(): { nodeId: string; face: Flow3DFace } | null {
    const visiblePorts = this.portPool.filter((mesh) => mesh.visible)
    if (!visiblePorts.length) return null
    const hits = this.raycaster.intersectObjects(visiblePorts, false)
    const hit = hits[0]
    if (!hit) return null
    const data = hit.object.userData as { nodeId?: string; face?: Flow3DFace }
    if (!data.nodeId || !data.face) return null
    return { nodeId: data.nodeId, face: data.face }
  }

  private pickWaypoint(): { edgeId: string; index: number } | null {
    if (!this.waypointMeshes.length) return null
    const hits = this.raycaster.intersectObjects(this.waypointMeshes, false)
    const hit = hits[0]
    if (!hit) return null
    const data = hit.object.userData as { edgeId?: string; index?: number }
    if (!data.edgeId || typeof data.index !== 'number') return null
    return { edgeId: data.edgeId, index: data.index }
  }

  private pickNode(): { id: string; point: Vec3 } | null {
    const meshes = [...this.nodeVisuals.values()].map((visual) => visual.mesh).filter((mesh) => mesh.visible)
    const hits = this.raycaster.intersectObjects(meshes, false)
    const hit = hits[0]
    if (!hit) return null
    const data = hit.object.userData as { id?: string }
    if (!data.id) return null
    return { id: data.id, point: toVec3(hit.point) }
  }

  private pickEdge(): { id: string; point: Vec3 } | null {
    const meshes = [...this.edgeVisuals.values()].map((visual) => visual.mesh).filter((mesh) => mesh.visible)
    const hits = this.raycaster.intersectObjects(meshes, false)
    const hit = hits[0]
    if (!hit) return null
    const data = hit.object.userData as { id?: string }
    if (!data.id) return null
    return { id: data.id, point: toVec3(hit.point) }
  }

  private pickFrame(): { id: string; point: Vec3 } | null {
    const meshes = [...this.frameVisuals.values()].map((visual) => visual.hit)
    const hits = this.raycaster.intersectObjects(meshes, false)
    const hit = hits[0]
    if (!hit) return null
    const data = hit.object.userData as { id?: string }
    if (!data.id) return null
    return { id: data.id, point: toVec3(hit.point) }
  }

  private groundPoint(y = 0): Vec3 | null {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y)
    const target = new THREE.Vector3()
    const hit = this.raycaster.ray.intersectPlane(plane, target)
    return hit ? toVec3(target) : null
  }

  private findTargetPortUnderPointer(
    sourceId: string,
  ): { nodeId: string; face: Flow3DFace } | null {
    const state = this.state
    if (!state) return null
    const nodeHit = this.pickNode()
    if (!nodeHit || nodeHit.id === sourceId) return null
    const node = state.nodes.find((item) => item.id === nodeHit.id)
    if (!node) return null
    const faces: Flow3DFace[] = node.ports?.length
      ? node.ports.map((port) => port.face)
      : ['+x', '-x', '+y', '-y', '+z', '-z']
    let bestFace: Flow3DFace = faces[0]!
    let bestDistance = Number.POSITIVE_INFINITY
    for (const face of faces) {
      const point = portPoint(node, face)
      const projected = new THREE.Vector3(...point).project(this.camera)
      const distance = Math.hypot(
        projected.x - this.pointer.x,
        projected.y - this.pointer.y,
      )
      if (distance < bestDistance) {
        bestDistance = distance
        bestFace = face
      }
    }
    return { nodeId: node.id, face: bestFace }
  }

  private readonly handlePointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || this.disposed) return
    if (!this.state) return
    if ((event.target as Node | null) !== this.renderer.domElement) return
    if (this.activeDrag) return
    // Let TransformControls handle its own gizmo handles.
    if (this.transformControls.axis) return
    this.updateRaycaster(event)

    const state = this.state
    if (state.readOnly) {
      const nodeHit = this.pickNode()
      if (nodeHit) {
        this.ignoreNextClick = true
        state.select({ kind: 'node', id: nodeHit.id })
      } else {
        const edgeHit = this.pickEdge()
        if (edgeHit) {
          this.ignoreNextClick = true
          state.select({ kind: 'edge', id: edgeHit.id })
        }
      }
      return
    }

    if (state.resizeEnabled) {
      const handleHit = this.pickResizeHandle()
      if (handleHit) {
        const node = state.nodes.find((item) => item.id === handleHit.nodeId)
        if (node) {
          event.preventDefault()
          event.stopPropagation()
          state.select({ kind: 'node', id: node.id })
          this.beginResizeDrag(node, handleHit, event)
          return
        }
      }
      const nodeHit = this.pickNode()
      if (nodeHit) {
        const node = state.nodes.find((item) => item.id === nodeHit.id)
        if (node && isResizablePrimitive(node.primitive)) {
          const face = this.resizeFaceForHit(node, nodeHit.point)
          event.preventDefault()
          event.stopPropagation()
          this.ignoreNextClick = true
          state.select({ kind: 'node', id: node.id })
          if (face) {
            this.beginResizeDrag(node, { kind: 'face', nodeId: node.id, face }, event)
          }
          return
        }
      }
    }

    const waypointHit = this.pickWaypoint()
    if (waypointHit) {
      const edge = state.edges.find((item) => item.id === waypointHit.edgeId)
      const point = edge?.waypoints?.[waypointHit.index]
      if (point) {
        event.preventDefault()
        event.stopPropagation()
        this.ignoreNextClick = true
        this.controls.enabled = false
        state.selectWaypoint(waypointHit)
        this.activeDrag = {
          kind: 'waypoint',
          edgeId: waypointHit.edgeId,
          index: waypointHit.index,
          startX: event.clientX,
          startY: event.clientY,
          startPoint: point,
          moved: false,
        }
        this.renderer.domElement.style.cursor = 'grabbing'
        return
      }
    }

    const portHit = this.pickPort()
    if (portHit) {
      event.preventDefault()
      event.stopPropagation()
      this.ignoreNextClick = true
      this.controls.enabled = false
      const node = state.nodes.find((item) => item.id === portHit.nodeId)
      if (!node) return
      const startPoint = portPoint(node, portHit.face)
      this.activeDrag = {
        kind: 'connection',
        sourceId: portHit.nodeId,
        sourceFace: portHit.face,
        startPoint,
        targetId: null,
        targetFace: null,
      }
      this.showTempLine(startPoint, startPoint)
      this.renderer.domElement.style.cursor = 'crosshair'
      return
    }

    const nodeHit = this.pickNode()
    if (nodeHit) {
      event.preventDefault()
      event.stopPropagation()
      this.ignoreNextClick = true
      state.select({ kind: 'node', id: nodeHit.id })
      if (!state.moveEnabled) return
      this.controls.enabled = false
      const node = state.nodes.find((item) => item.id === nodeHit.id)
      const point = node ? this.groundPoint(node.y) : null
      if (!node || !point) return
      this.activeDrag = {
        kind: 'node',
        nodeId: node.id,
        startX: event.clientX,
        startY: event.clientY,
        startPoint: point,
        moved: false,
        proxy: null,
      }
      return
    }

    const edgeHit = this.pickEdge()
    if (edgeHit) {
      event.preventDefault()
      event.stopPropagation()
      this.ignoreNextClick = true
      state.select({ kind: 'edge', id: edgeHit.id })
      return
    }

    const frameHit = this.pickFrame()
    if (frameHit) {
      event.preventDefault()
      event.stopPropagation()
      this.ignoreNextClick = true
      state.select({ kind: 'frame', id: frameHit.id })
      if (!state.moveEnabled) return
      this.controls.enabled = false
      const frame = state.frames.find((item) => item.id === frameHit.id)
      const point = frame ? this.groundPoint(frame.y) : null
      if (!frame || !point) return
      this.activeDrag = {
        kind: 'frame',
        frameId: frame.id,
        startX: event.clientX,
        startY: event.clientY,
        startPoint: point,
        moved: false,
        last: null,
      }
      return
    }

    // Blank left click: OrbitControls pans; remember whether it was a click.
    this.ignoreNextClick = false
    this.pointerDown = { x: event.clientX, y: event.clientY, blank: true }
  }

  private readonly handleClick = (event: MouseEvent) => {
    if (this.disposed) return
    if ((event.target as Node | null) !== this.renderer.domElement) return
    if (this.ignoreNextClick) {
      this.ignoreNextClick = false
      return
    }
    const down = this.pointerDown
    this.pointerDown = null
    if (!down) return
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4) return
    this.state?.select(null)
  }

  private readonly handleDoubleClick = (event: MouseEvent) => {
    if (!this.state || this.state.readOnly) return
    if ((event.target as Node | null) !== this.renderer.domElement) return
    this.updateRaycaster(event)
    const edgeHit = this.pickEdge()
    if (!edgeHit) return
    const edge = this.state.edges.find((item) => item.id === edgeHit.id)
    if (!edge || edge.edgeShape !== 'pipe') return
    const visual = this.edgeVisuals.get(edge.id)
    if (!visual) return
    const point = nearestPointOnPolyline(edgeHit.point, visual.points) ?? edgeHit.point
    const waypoints = edge.waypoints ?? []
    const source = visual.points[0] ?? point
    const clickDistance = Math.hypot(
      point[0] - source[0],
      point[1] - source[1],
      point[2] - source[2],
    )
    let insertIndex = 0
    for (const waypoint of waypoints) {
      const waypointDistance = Math.hypot(
        waypoint[0] - source[0],
        waypoint[1] - source[1],
        waypoint[2] - source[2],
      )
      if (waypointDistance < clickDistance) insertIndex += 1
    }
    this.state.addWaypoint(edge.id, point, insertIndex)
    this.syncState(useFlow3DStore.getState())
  }

  private readonly handlePointerMove = (event: PointerEvent) => {
    if (this.disposed) return
    const state = this.state
    if (!state) return
    this.updateRaycaster(event)
    if (this.activeDrag) {
      this.handleActiveDragMove(event)
      return
    }
    if ((event.target as Node | null) !== this.renderer.domElement) return
    if (this.transformControls.axis || this.transformDragging) return

    if (state.resizeEnabled && this.handleResizeHover(state, event)) return

    const waypointHit = this.pickWaypoint()
    if (waypointHit) {
      this.renderer.domElement.style.cursor = 'grab'
      return
    }
    const portHit = this.pickPort()
    if (portHit) {
      this.hoveredNodeId = portHit.nodeId
      this.hoveredPort = portHit
      this.hoveredEdgeId = null
      this.hoveredFrameId = null
      this.updatePortVisuals(state)
      this.updateSelectionVisuals(state)
      this.renderer.domElement.style.cursor = 'crosshair'
      return
    }
    const nodeHit = this.pickNode()
    if (nodeHit) {
      if (this.hoveredNodeId !== nodeHit.id || this.hoveredPort) {
        this.hoveredNodeId = nodeHit.id
        this.hoveredPort = null
        this.updatePortVisuals(state)
        this.updateSelectionVisuals(state)
      }
      this.hoveredEdgeId = null
      this.hoveredFrameId = null
      this.renderer.domElement.style.cursor = state.moveEnabled ? 'grab' : 'pointer'
      return
    }
    const edgeHit = this.pickEdge()
    if (edgeHit) {
      const changed = this.hoveredEdgeId !== edgeHit.id || this.hoveredNodeId
      this.hoveredEdgeId = edgeHit.id
      this.hoveredNodeId = null
      this.hoveredPort = null
      this.hoveredFrameId = null
      if (changed) {
        this.updatePortVisuals(state)
        this.updateSelectionVisuals(state)
      }
      this.renderer.domElement.style.cursor = 'pointer'
      return
    }
    const frameHit = this.pickFrame()
    if (frameHit) {
      const changed = this.hoveredFrameId !== frameHit.id || this.hoveredNodeId || this.hoveredEdgeId
      this.hoveredFrameId = frameHit.id
      this.hoveredNodeId = null
      this.hoveredEdgeId = null
      this.hoveredPort = null
      if (changed) {
        this.updatePortVisuals(state)
        this.updateSelectionVisuals(state)
      }
      this.renderer.domElement.style.cursor = state.moveEnabled ? 'grab' : 'pointer'
      return
    }
    if (this.hoveredNodeId || this.hoveredEdgeId || this.hoveredFrameId || this.hoveredPort) {
      this.hoveredNodeId = null
      this.hoveredEdgeId = null
      this.hoveredFrameId = null
      this.hoveredPort = null
      this.updatePortVisuals(state)
      this.updateSelectionVisuals(state)
    }
    this.renderer.domElement.style.cursor = 'default'
  }

  private handleActiveDragMove(event: PointerEvent) {
    const drag = this.activeDrag
    const state = this.state
    if (!drag || !state) return
    this.updateRaycaster(event)

    if (drag.kind === 'resize') {
      this.handleResizeDragMove(event, drag)
      return
    }

    if (drag.kind === 'placement') {
      const point = this.groundPoint(0)
      if (!point) return
      drag.point = point
      this.updatePlacementGhost(drag, point, state)
      return
    }

    if (drag.kind === 'connection') {
      const hostY = drag.startPoint[1]
      const point = this.groundPoint(hostY) ?? drag.startPoint
      this.showTempLine(drag.startPoint, point)
      const target = this.findTargetPortUnderPointer(drag.sourceId)
      drag.targetId = target?.nodeId ?? null
      drag.targetFace = target?.face ?? null
      if (target) {
        this.hoveredNodeId = target.nodeId
        this.hoveredPort = target
        this.updatePortVisuals(state)
      }
      this.renderer.domElement.style.cursor = 'crosshair'
      return
    }

    if (drag.kind === 'node') {
      const node = state.nodes.find((item) => item.id === drag.nodeId)
      if (!node) return
      if (!drag.moved) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 3) return
        drag.moved = true
        const visual = this.nodeVisuals.get(node.id)
        if (visual) {
          visual.mesh.visible = false
          visual.labelSprite.visible = false
        }
        const proxy = this.createNodeProxy(node)
        if (proxy) {
          drag.proxy = proxy
          this.proxyGroup.add(proxy)
        }
        this.renderer.domElement.style.cursor = 'grabbing'
      }
      const point = this.groundPoint(node.y)
      if (!point) return
      const proposed: Vec3 = [
        snapToGrid(node.x + point[0] - drag.startPoint[0], state.grid.unit),
        node.y,
        snapToGrid(node.z + point[2] - drag.startPoint[2], state.grid.unit),
      ]
      const resolved = resolveNodePosition(
        node,
        [node.x, node.y, node.z],
        proposed,
        state.nodes,
        state.grid,
      )
      if (drag.proxy) drag.proxy.position.set(...resolved)
      return
    }

    if (drag.kind === 'waypoint') {
      const edge = state.edges.find((item) => item.id === drag.edgeId)
      if (!edge) return
      if (!drag.moved) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 2) return
        drag.moved = true
        this.renderer.domElement.style.cursor = 'grabbing'
      }
      const point = this.groundPoint(drag.startPoint[1])
      if (!point) return
      const proposed: Vec3 = [
        snapToGrid(point[0], state.grid.unit),
        drag.startPoint[1],
        snapToGrid(point[2], state.grid.unit),
      ]
      const clamped = clampWaypoint(proposed, edge, state.nodes, state.grid)
      drag.startPoint = clamped
      const mesh = this.waypointMeshes.find((item) => {
        const data = item.userData as { edgeId?: string; index?: number }
        return data.edgeId === drag.edgeId && data.index === drag.index
      })
      mesh?.position.set(...clamped)
      this.previewEdge(edge, state, clamped)
      return
    }

    if (drag.kind === 'frame') {
      const frame = state.frames.find((item) => item.id === drag.frameId)
      if (!frame) return
      if (!drag.moved) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 3) return
        drag.moved = true
        this.renderer.domElement.style.cursor = 'grabbing'
      }
      const point = this.groundPoint(frame.y)
      if (!point) return
      const proposed: Vec3 = [
        snapToGrid(frame.x + point[0] - drag.startPoint[0], state.grid.unit),
        frame.y,
        snapToGrid(frame.z + point[2] - drag.startPoint[2], state.grid.unit),
      ]
      const resolved = resolveFrameMove(frame, proposed, state.frames, state.nodes, state.grid)
      drag.last = resolved
      const dx = resolved[0] - frame.x
      const dy = resolved[1] - frame.y
      const dz = resolved[2] - frame.z
      const visual = this.frameVisuals.get(frame.id)
      visual?.visual.position.set(resolved[0], resolved[1], resolved[2])
      visual?.hit.position.set(resolved[0], resolved[1], resolved[2])
      visual?.labelSprite.position.set(
        resolved[0],
        resolved[1] + frame.height / 2 + 0.28,
        resolved[2],
      )
      for (const node of state.nodes) {
        if (node.parentId !== frame.id) continue
        const nodeVisual = this.nodeVisuals.get(node.id)
        nodeVisual?.mesh.position.set(node.x + dx, node.y + dy, node.z + dz)
        nodeVisual?.labelSprite.position.set(node.x + dx, node.y + dy, node.z + dz)
      }
      return
    }
  }

  private readonly handlePointerUp = (event: PointerEvent) => {
    const drag = this.activeDrag
    if (!drag) {
      this.pointerDown = null
      if (!this.transformDragging) this.controls.enabled = true
      return
    }
    this.activeDrag = null
    const state = this.state
    if (drag.kind === 'resize') {
      this.controls.enabled = true
      this.renderer.domElement.style.cursor = 'default'
      if (drag.moved) {
        useFlow3DStore.getState().resizeNodeGeometry(
          drag.nodeId,
          drag.lastPosition,
          drag.lastSize,
        )
      }
      this.syncState(useFlow3DStore.getState(), true)
      return
    }
    if (drag.kind === 'placement') {
      const rect = this.renderer.domElement.getBoundingClientRect()
      const inside =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      this.controls.enabled = true
      this.renderer.domElement.style.cursor = 'default'
      if (inside) {
        this.finishPlacement(drag)
      } else {
        if (drag.ghost) {
          this.proxyGroup.remove(drag.ghost)
          ;(drag.ghost.material as THREE.Material).dispose()
          drag.ghost = null
        }
      }
      return
    }
    if (drag.kind === 'connection') {
      this.removeTempLine()
      this.controls.enabled = true
      this.renderer.domElement.style.cursor = 'default'
      if (drag.targetId && drag.targetFace && state) {
        const store = useFlow3DStore.getState()
        if (!store.readOnly) {
          const id = store.addEdge(
            drag.sourceId,
            drag.sourceFace,
            drag.targetId,
            drag.targetFace,
            'line',
          )
          if (id) this.syncState(useFlow3DStore.getState(), true)
        }
      }
      this.hoveredPort = null
      if (state) this.updatePortVisuals(state)
      return
    }
    if (drag.kind === 'node') {
      this.controls.enabled = true
      this.renderer.domElement.style.cursor = 'default'
      const visual = this.nodeVisuals.get(drag.nodeId)
      const proxy = drag.proxy
      if (proxy) {
        this.proxyGroup.remove(proxy)
        ;(proxy.material as THREE.Material).dispose()
      }
      if (visual) visual.mesh.visible = true
      if (drag.moved && proxy && state) {
        useFlow3DStore.getState().moveNode(drag.nodeId, toVec3(proxy.position))
        this.syncState(useFlow3DStore.getState(), true)
      } else {
        this.syncState(useFlow3DStore.getState(), true)
      }
      return
    }
    if (drag.kind === 'waypoint') {
      this.controls.enabled = true
      this.renderer.domElement.style.cursor = 'default'
      if (drag.moved) {
        useFlow3DStore.getState().moveWaypoint(drag.edgeId, drag.index, drag.startPoint)
      }
      this.syncState(useFlow3DStore.getState(), true)
      return
    }
    if (drag.kind === 'frame') {
      this.controls.enabled = true
      this.renderer.domElement.style.cursor = 'default'
      if (drag.moved && drag.last) {
        useFlow3DStore.getState().moveFrame(drag.frameId, drag.last)
      }
      this.syncState(useFlow3DStore.getState(), true)
    }
  }

  private readonly handleKeyDown = (event: KeyboardEvent) => {
    const target = event.target
    if (
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return
    }
    if (event.key === 'Escape') {
      if (this.activeDrag) {
        this.cancelActiveDrag()
        event.preventDefault()
        return
      }
      if (this.state?.selected) {
        this.state.select(null)
        return
      }
    }
    if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      this.state &&
      !this.state.readOnly &&
      !(event.target instanceof HTMLInputElement) &&
      !(event.target instanceof HTMLTextAreaElement)
    ) {
      if (this.state.selectedWaypoint) {
        this.state.removeWaypoint(
          this.state.selectedWaypoint.edgeId,
          this.state.selectedWaypoint.index,
        )
        this.syncState(useFlow3DStore.getState(), true)
        event.preventDefault()
        return
      }
      if (this.state.selected) {
        this.state.deleteSelection()
        this.syncState(useFlow3DStore.getState(), true)
        event.preventDefault()
      }
    }
  }

  private cancelActiveDrag() {
    const drag = this.activeDrag
    if (!drag) return
    this.activeDrag = null
    if (drag.kind === 'node') {
      if (drag.proxy) {
        this.proxyGroup.remove(drag.proxy)
        ;(drag.proxy.material as THREE.Material).dispose()
      }
      const visual = this.nodeVisuals.get(drag.nodeId)
      if (visual) {
        visual.mesh.visible = true
        visual.labelSprite.visible = true
      }
    } else if (drag.kind === 'connection') {
      this.removeTempLine()
    } else if (drag.kind === 'placement') {
      if (drag.ghost) this.proxyGroup.remove(drag.ghost)
    } else if (drag.kind === 'resize') {
      this.resizeHoveredHandle = null
      this.resizeHighlightFace = null
      this.syncState(useFlow3DStore.getState(), true)
    } else if (drag.kind === 'frame') {
      this.syncState(useFlow3DStore.getState(), true)
    } else if (drag.kind === 'waypoint') {
      this.syncState(useFlow3DStore.getState(), true)
    }
    this.controls.enabled = true
    this.renderer.domElement.style.cursor = 'default'
  }

  private createNodeProxy(node: Flow3DNode): THREE.Mesh | null {
    const geometry = this.geometries.get(node.primitive)
    if (!geometry) return null
    const material = new THREE.MeshStandardMaterial({
      color: flow3dNodeColor(node.theme),
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      roughness: 0.5,
      metalness: 0.1,
    })
    const proxy = new THREE.Mesh(geometry, material)
    proxy.position.set(node.x, node.y, node.z)
    proxy.scale.set(node.width, node.height, node.depth)
    proxy.userData = { kind: 'proxy' }
    return proxy
  }

  private updatePlacementGhost(
    drag: Extract<ActiveDrag, { kind: 'placement' }>,
    point: Vec3,
    state: Flow3DState,
  ) {
    const isFrame = drag.primitive === null
    const primitive: Flow3DPrimitive = drag.primitive ?? 'box'
    const size: Vec3 = isFrame ? [6, 4, 6] : defaultNodeSize(primitive)
    const bounds = worldBounds(state.grid)
    const x = snapToGrid(point[0], state.grid.unit)
    const z = snapToGrid(point[2], state.grid.unit)
    const y = size[1] / 2
    const candidateX = clampNumber(x, bounds.min[0] + size[0] / 2, bounds.max[0] - size[0] / 2)
    const candidateZ = clampNumber(z, bounds.min[2] + size[2] / 2, bounds.max[2] - size[2] / 2)
    let resolved: Vec3 = [candidateX, y, candidateZ]
    if (!isFrame) {
      const tempNode: Flow3DNode = {
        id: '__placement__',
        kind: 'action',
        label: '',
        x: candidateX,
        y,
        z: candidateZ,
        width: size[0],
        height: size[1],
        depth: size[2],
        primitive,
        theme: 'blue',
      }
      resolved = findFreeNodePosition(tempNode, resolved, state.nodes, state.grid)
    }
    drag.point = resolved
    let ghost = drag.ghost
    if (!ghost) {
      const geometry = this.geometries.get(primitive) ?? this.geometries.get('box')!
      this.placementGhostMaterial?.dispose()
      this.placementGhostMaterial = new THREE.MeshStandardMaterial({
        color: 0x60a5fa,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
      ghost = new THREE.Mesh(geometry, this.placementGhostMaterial)
      ghost.userData = { kind: 'proxy' }
      drag.ghost = ghost
      this.proxyGroup.add(ghost)
    }
    const ghostSize: Vec3 = isFrame ? [6, 4, 6] : size
    ghost.scale.set(ghostSize[0], ghostSize[1], ghostSize[2])
    ghost.position.set(resolved[0], resolved[1], resolved[2])
  }

  private finishPlacement(drag: Extract<ActiveDrag, { kind: 'placement' }>) {
    if (drag.ghost) {
      this.proxyGroup.remove(drag.ghost)
      ;(drag.ghost.material as THREE.Material).dispose()
    }
    this.placementGhostMaterial = null
    const state = this.state
    if (!state || !drag.point) return
    if (drag.primitive === null) {
      useFlow3DStore.getState().addFrame(drag.point)
    } else {
      const store = useFlow3DStore.getState()
      const point = drag.point
      const frame = store.frames.find((item) => {
        const box = frameBounds(item)
        return (
          point[0] >= box.min[0] &&
          point[0] <= box.max[0] &&
          point[2] >= box.min[2] &&
          point[2] <= box.max[2]
        )
      })
      store.addNode(drag.primitive, point, frame ? { parentId: frame.id } : undefined)
    }
    this.syncState(useFlow3DStore.getState())
  }

  private showTempLine(start: Vec3, end: Vec3) {
    if (!this.tempLine) {
      const geometry = new THREE.BufferGeometry()
      const material = new THREE.LineBasicMaterial({ color: 0xf59e0b })
      this.tempLine = new THREE.Line(geometry, material)
      this.scene.add(this.tempLine)
    }
    const positions = new Float32Array([...start, ...end])
    this.tempLine.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(positions, 3),
    )
    this.tempLine.geometry.computeBoundingSphere()
  }

  private removeTempLine() {
    if (!this.tempLine) return
    this.scene.remove(this.tempLine)
    this.tempLine.geometry.dispose()
    ;(this.tempLine.material as THREE.Material).dispose()
    this.tempLine = null
  }

  private previewEdge(edge: Flow3DEdge, state: Flow3DState, previewWaypoint: Vec3) {
    const waypoints = (edge.waypoints ?? []).map((point, index) =>
      this.activeDrag?.kind === 'waypoint' && this.activeDrag.index === index
        ? previewWaypoint
        : point,
    )
    const path = buildEdgePath(edge, state.nodes, state.grid, waypoints)
    const visual = this.edgeVisuals.get(edge.id)
    if (!path || !visual) return
    this.applyEdgeVisual(visual, edge, path.points)
    visual.routeSignature = ''
  }

  private renderLoop = () => {
    if (this.disposed) return
    this.raf = window.requestAnimationFrame(this.renderLoop)
    if (document.hidden) return
    const seconds = performance.now() / 1000
    for (const visual of this.edgeVisuals.values()) {
      if (!visual.flowTexture) continue
      const speed = visual.edgeShape === 'pipe' ? FLOW_PIPE_SPEED : FLOW_LINE_SPEED
      const spacing = Math.max(0.2, visual.flowSpacing)
      visual.flowTexture.offset.x = -((seconds * speed) / spacing) % 1
    }
    this.controls.update()
    this.clampTarget()
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    window.cancelAnimationFrame(this.raf)
    window.clearTimeout(this.viewportSaveTimer)
    this.closeActiveDragResources()
    this.removeControlListener()
    this.resizeObserver.disconnect()
    this.container.removeEventListener('pointerdown', this.handlePointerDown, true)
    this.container.removeEventListener('click', this.handleClick)
    this.container.removeEventListener('dblclick', this.handleDoubleClick)
    window.removeEventListener('pointermove', this.handlePointerMove, true)
    window.removeEventListener('pointerup', this.handlePointerUp, true)
    window.removeEventListener('keydown', this.handleKeyDown, true)
    this.transformControls.detach()
    this.transformControls.dispose()
    this.controls.dispose()
    for (const visual of this.nodeVisuals.values()) {
      visual.material.dispose()
      visual.labelMaterial.dispose()
      visual.labelTexture.dispose()
    }
    for (const visual of this.frameVisuals.values()) {
      visual.visual.geometry.dispose()
      visual.hit.geometry.dispose()
      visual.material.dispose()
      visual.labelMaterial.dispose()
      visual.labelTexture.dispose()
      ;(visual.hit.material as THREE.Material).dispose()
    }
    for (const visual of this.edgeVisuals.values()) {
      this.clearEdgeLabel(visual)
      this.clearEdgeContent(visual)
      visual.material.dispose()
    }
    for (const geometry of this.geometries.values()) geometry.dispose()
    this.portGeometry.dispose()
    this.portMaterial.dispose()
    this.portHoverMaterial.dispose()
    this.resizeCornerGeometry.dispose()
    this.resizeFaceGeometry.dispose()
    this.resizePlaneGeometry.dispose()
    this.resizeCircleGeometry.dispose()
    this.resizeNormalMaterial.dispose()
    this.resizeHoverMaterial.dispose()
    this.resizeHighlightMaterial.dispose()
    this.resizeHandleSpecs.clear()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  private closeActiveDragResources() {
    this.cancelActiveDrag()
    this.removeTempLine()
  }
}
