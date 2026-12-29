import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { ViewHelper } from 'three/examples/jsm/helpers/ViewHelper.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { flow3dEdgeColor, flow3dNodeColor } from '../model/presets'
import {
  buildFrameResizeAnchor,
  buildResizeAnchor,
  clampNodeSize,
  expandAABB,
  clampNumber,
  findFreeNodePosition,
  frameBounds,
  nodeBounds,
  portPoint,
  constrainResizeToFrames,
  resolveAnchoredFrameResize,
  resolveAnchoredResize,
  resolveFrameMove,
  resolveNodePosition,
  snapNodeToFrames,
  snapToGrid,
  worldBounds,
  type AABB,
  type Vec3,
  type ResizeAnchor,
} from '../model/geometry'
import {
  EDGE_ROUTE_CLEARANCE,
  buildEdgePath,
  polylineIntersectsBox,
} from '../model/routing'
import {
  DEFAULT_NODE_OPACITY,
  MAX_NODE_OPACITY,
  MIN_NODE_OPACITY,
  defaultNodeSize,
  faceVector,
  type Flow3DEdge,
  type Flow3DFace,
  type Flow3DFrame,
  type Flow3DGrid,
  type Flow3DNode,
  type Flow3DPrimitive,
} from '../model/types'
import {
  EDGE_FLOW_SELECTED_WIDTH,
  EDGE_FLOW_WIDTH,
  EDGE_LINE_HOVER_WIDTH,
  EDGE_LINE_SELECTED_WIDTH,
  EDGE_LINE_WIDTH,
  FLOW_DASH_SIZE,
  FLOW_GAP_SIZE,
  FLOW_LINE_SPEED,
  LINE_CORNER_RADIUS,
  sampleRoundedPath,
} from './edgeGeometry'
import { createNodeLabelTexture } from './nodeLabel'
import { useFlow3DStore, type Flow3DFocusTarget, type Flow3DState } from '../store/flow3dStore'

const SELECTED_EMISSIVE = 0.55
const HOVER_EMISSIVE = 0.3
const VIEWPORT_TTL_MS = 7 * 24 * 60 * 60 * 1000
const EDGE_HIGHLIGHT_COLOR = new THREE.Color(0xffffff)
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
  visual: LineSegments2
  hit: THREE.Mesh
  material: LineMaterial
  labelSprite: THREE.Sprite
  labelMaterial: THREE.SpriteMaterial
  labelTexture: THREE.CanvasTexture
  labelText: string
  labelAspect: number
  source: Flow3DFrame
}

interface NodeGeometryChanges {
  ids: Set<string>
  boxes: AABB[]
}

interface SyncStateOptions {
  forceNodes?: boolean
  forceFrames?: boolean
  forceEdges?: boolean
}

type TransformStart =
  | { kind: 'node'; nodeId: string; position: Vec3; size: Vec3; primitive: Flow3DPrimitive }
  | { kind: 'frame'; frameId: string; position: Vec3; size: Vec3 }

interface EdgeVisual {
  line: Line2
  material: LineMaterial
  baseColor: THREE.Color
  points: Vec3[]
  routeSignature: string
  colorType: string
  flowLine: Line2 | null
  flowMaterial: LineMaterial | null
  labelSprite: THREE.Sprite | null
  labelMaterial: THREE.SpriteMaterial | null
  labelTexture: THREE.CanvasTexture | null
  labelText: string
  labelT: number
}

type ResizeSigns = { x: 1 | -1; y: 1 | -1; z: 1 | -1 }

type ResizeTarget =
  | { kind: 'node'; node: Flow3DNode }
  | { kind: 'frame'; frame: Flow3DFrame }

type ResizeHandleSpec =
  | { kind: 'corner'; targetKind: 'node' | 'frame'; targetId: string; signs: ResizeSigns }
  | { kind: 'face'; targetKind: 'node'; targetId: string; face: Flow3DFace }

interface ActiveResizeDrag {
  kind: 'resize'
  targetKind: 'node' | 'frame'
  targetId: string
  spec: ResizeHandleSpec
  anchor: ResizeAnchor
  startNode: Flow3DNode | null
  startFrame: Flow3DFrame | null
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
  return (
    a.kind === b.kind &&
    a.targetKind === b.targetKind &&
    a.targetId === b.targetId &&
    handleSpecKey(a) === handleSpecKey(b)
  )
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
  private readonly viewHelper: ViewHelper
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointer = new THREE.Vector2()
  private readonly unitsGroup = new THREE.Group()
  private readonly nodesGroup = new THREE.Group()
  private readonly framesGroup = new THREE.Group()
  private readonly edgesGroup = new THREE.Group()
  private readonly portsGroup = new THREE.Group()
  private readonly proxyGroup = new THREE.Group()
  private readonly resizeGroup = new THREE.Group()
  private readonly geometries = new Map<Flow3DPrimitive, THREE.BufferGeometry>()
  private readonly frameLineGeometry: LineSegmentsGeometry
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
  private resizeHandleKind: 'node' | 'frame' | null = null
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
  private transformStart: TransformStart | null = null
  private transformLastLegal: Vec3 | null = null
  private pendingEdgePreviewNode: Flow3DNode | null = null
  private lastFocusCenter: Vec3 | null = null
  private focusAnimation: {
    fromTarget: THREE.Vector3
    toTarget: THREE.Vector3
    fromPosition: THREE.Vector3
    toPosition: THREE.Vector3
    startTime: number
    duration: number
  } | null = null
  private lastFrameTime = 0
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
      this.proxyGroup,
      this.resizeGroup,
    )

    this.geometries.set('box', new THREE.BoxGeometry(1, 1, 1))
    this.geometries.set('roundedBox', new RoundedBoxGeometry(1, 1, 1, 4, 0.16))
    this.geometries.set('sphere', new THREE.SphereGeometry(0.5, 24, 16))
    this.geometries.set('cylinder', new THREE.CylinderGeometry(0.5, 0.5, 1, 24))
    this.geometries.set('octahedron', new THREE.OctahedronGeometry(0.5))

    const frameBox = new THREE.BoxGeometry(1, 1, 1)
    const frameEdges = new THREE.EdgesGeometry(frameBox)
    this.frameLineGeometry = new LineSegmentsGeometry().fromEdgesGeometry(frameEdges)
    frameBox.dispose()
    frameEdges.dispose()

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.09
    this.controls.minDistance = 4
    this.controls.maxDistance = 160
    this.controls.minPolarAngle = 0.001
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02
    this.controls.zoomToCursor = true
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: -1 as unknown as THREE.MOUSE,
    }
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    }

    this.viewHelper = new ViewHelper(this.camera, this.renderer.domElement)
    this.viewHelper.location = { top: null, right: 18, bottom: 18, left: null }
    this.viewHelper.setLabels('X', 'Y', 'Z')
    this.viewHelper.setLabelStyle('600 22px system-ui, sans-serif', '#f8fafc', 16)
    const helperInteraction = this.viewHelper as unknown as {
      _interactiveObjects?: Array<{ userData?: { type?: string } }>
    }
    if (helperInteraction._interactiveObjects) {
      helperInteraction._interactiveObjects =
        helperInteraction._interactiveObjects.filter(
          (object) => object.userData?.type !== 'negY',
        )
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
        this.transformControls.enabled = true
        this.controls.enabled = true
        this.commitTransform()
      }
    })
    this.transformControls.addEventListener('objectChange', () => {
      if (this.transformDragging) this.constrainTransformObject()
    })

    this.container.addEventListener('pointerdown', this.handlePointerDown, true)
    this.container.addEventListener('click', this.handleClick)
    this.container.addEventListener('contextmenu', this.handleContextMenu)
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
    this.controls.addEventListener('start', this.handleControlStart)
    this.controls.addEventListener('end', this.handleControlEnd)
  }

  private removeControlListener() {
    this.controls.removeEventListener('change', this.onControlsChange)
    this.controls.removeEventListener('start', this.handleControlStart)
    this.controls.removeEventListener('end', this.handleControlEnd)
  }

  private readonly handleControlStart = () => {
    this.completeFocusAnimation()
    this.renderer.domElement.style.cursor = 'grabbing'
  }

  private readonly handleControlEnd = () => {
    this.renderer.domElement.style.cursor = 'grab'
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
    for (const visual of this.frameVisuals.values()) {
      visual.material.resolution.set(width, height)
    }
    for (const visual of this.edgeVisuals.values()) {
      visual.material.resolution.set(width, height)
      visual.flowMaterial?.resolution.set(width, height)
    }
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
    const distance = clampNumber(radius / Math.tan((this.camera.fov * Math.PI) / 360), 8, 140)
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

  focusOn(target: Flow3DFocusTarget | null) {
    if (this.disposed) return
    if (!target) {
      this.focusAnimation = null
      this.lastFocusCenter = null
      if (!this.activeDrag && !this.transformDragging) this.controls.enabled = true
      return
    }
    const state = useFlow3DStore.getState()
    const center = this.focusCenter(target, state.nodes, state.frames)
    if (!center) {
      this.focusAnimation = null
      this.lastFocusCenter = null
      return
    }
    this.lastFocusCenter = [...center]
    this.animateFocusTo(center)
  }

  private animateFocusTo(center: Vec3) {
    if (this.disposed) return
    if (this.focusAnimation) this.completeFocusAnimation()
    const toTarget = new THREE.Vector3(center[0], center[1], center[2])
    const fromTarget = this.controls.target.clone()
    if (fromTarget.distanceTo(toTarget) < 1e-4) return
    const offset = this.camera.position.clone().sub(this.controls.target)
    const toPosition = toTarget.clone().add(offset)
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      this.focusAnimation = null
      this.controls.target.copy(toTarget)
      this.camera.position.copy(toPosition)
      this.controls.update()
      this.persistViewport()
      return
    }
    this.focusAnimation = {
      fromTarget,
      toTarget,
      fromPosition: this.camera.position.clone(),
      toPosition,
      startTime: performance.now(),
      duration: 300,
    }
    if (!this.activeDrag && !this.transformDragging) this.controls.enabled = false
  }

  private completeFocusAnimation() {
    const animation = this.focusAnimation
    if (!animation) return
    this.focusAnimation = null
    this.controls.target.copy(animation.toTarget)
    this.camera.position.copy(animation.toPosition)
    if (!this.activeDrag && !this.transformDragging) this.controls.enabled = true
    this.controls.update()
    this.persistViewport()
  }

  private focusCenter(
    target: Flow3DFocusTarget,
    nodes: Flow3DNode[],
    frames: Flow3DFrame[],
  ): Vec3 | null {
    if (target.kind === 'node') {
      const node = nodes.find((item) => item.id === target.id)
      return node ? [node.x, node.y, node.z] : null
    }
    const frame = frames.find((item) => item.id === target.id)
    return frame ? [frame.x, frame.y, frame.z] : null
  }

  private syncCameraFocusTracking(state: Flow3DState) {
    if (!state.focusTarget) {
      this.lastFocusCenter = null
      return
    }
    const center = this.focusCenter(state.focusTarget, state.nodes, state.frames)
    if (!center) {
      this.lastFocusCenter = null
      return
    }
    const previous = this.lastFocusCenter
    this.lastFocusCenter = [...center]
    if (
      previous &&
      Math.abs(previous[0] - center[0]) < 1e-4 &&
      Math.abs(previous[1] - center[1]) < 1e-4 &&
      Math.abs(previous[2] - center[2]) < 1e-4
    ) {
      return
    }
    this.animateFocusTo(center)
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
    useFlow3DStore
      .getState()
      .setPlacementHint(
        primitive === 'frame'
          ? '点击画布放置 Frame · Esc 取消'
          : '点击画布放置节点 · Esc 取消',
      )
  }

  syncState(state: Flow3DState, options: SyncStateOptions = {}) {
    this.state = state
    this.pendingEdgePreviewNode = null
    this.syncGrid(state.grid)
    const gridChanged = state.grid !== this.lastGrid
    const nodesArrayChanged = state.nodes !== this.lastNodes
    const framesArrayChanged = state.frames !== this.lastFrames
    const edgesArrayChanged = state.edges !== this.lastEdges
    const geometryChanges =
      nodesArrayChanged
        ? this.computeNodeGeometryChanges(this.lastNodes, state.nodes)
        : null
    if (nodesArrayChanged || options.forceNodes) {
      this.syncNodes(state, Boolean(options.forceNodes))
    }
    if (framesArrayChanged || options.forceFrames) {
      this.syncFrames(state, Boolean(options.forceFrames))
    }
    const edgesDirty =
      edgesArrayChanged ||
      gridChanged ||
      (geometryChanges !== null && geometryChanges.ids.size > 0)
    if (edgesDirty || options.forceEdges) {
      this.syncEdges(state, {
        force: Boolean(options.forceEdges || gridChanged),
        changes: geometryChanges,
      })
    }
    this.lastNodes = state.nodes
    this.lastFrames = state.frames
    this.lastEdges = state.edges
    this.lastGrid = state.grid
    this.updateSelectionVisuals(state)
    this.updatePortVisuals(state)
    this.syncResizeHandles(state)
    this.syncTransformControl()
    if (!this.didAutoFit) {
      this.didAutoFit = true
      if (!this.restoredViewport && (state.nodes.length > 0 || state.frames.length > 0)) {
        this.fitAll()
      }
    }
    this.syncCameraFocusTracking(state)
  }

  private computeNodeGeometryChanges(
    previous: Flow3DNode[] | null,
    next: Flow3DNode[],
  ): NodeGeometryChanges {
    const changes: NodeGeometryChanges = { ids: new Set(), boxes: [] }
    const previousById = new Map<string, Flow3DNode>()
    for (const node of previous ?? []) previousById.set(node.id, node)
    for (const node of next) {
      const old = previousById.get(node.id)
      if (old) previousById.delete(node.id)
      const changed =
        !old ||
        old.x !== node.x ||
        old.y !== node.y ||
        old.z !== node.z ||
        old.width !== node.width ||
        old.height !== node.height ||
        old.depth !== node.depth
      if (!changed) continue
      changes.ids.add(node.id)
      changes.boxes.push(expandAABB(nodeBounds(node), EDGE_ROUTE_CLEARANCE))
    }
    for (const removedId of previousById.keys()) {
      changes.ids.add(removedId)
    }
    return changes
  }

  syncInteractionState(state: Flow3DState) {
    this.state = state
    this.updateSelectionVisuals(state)
    this.updatePortVisuals(state)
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
          depthWrite: false,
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
        const material = new LineMaterial({
          color: 0x64748b,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        })
        material.uniforms.linewidth!.value = 2
        material.resolution.set(
          Math.max(1, this.container.clientWidth),
          Math.max(1, this.container.clientHeight),
        )
        const lines = new LineSegments2(this.frameLineGeometry, material)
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
      visual.hit.geometry.dispose()
      visual.material.dispose()
      visual.labelMaterial.dispose()
      visual.labelTexture.dispose()
      ;(visual.hit.material as THREE.Material).dispose()
      this.frameVisuals.delete(id)
    }
  }

  private clearEdgeContent(visual: EdgeVisual) {
    visual.line.geometry.dispose()
    if (visual.flowLine) {
      this.edgesGroup.remove(visual.flowLine)
      visual.flowLine = null
    }
    visual.flowMaterial?.dispose()
    visual.flowMaterial = null
  }

  private setEdgeVisible(visual: EdgeVisual, visible: boolean) {
    visual.line.visible = visible
    if (visual.flowLine) visual.flowLine.visible = visible
  }

  private applyEdgeColor(visual: EdgeVisual, edge: Flow3DEdge) {
    const color = flow3dEdgeColor(edge.type)
    visual.baseColor.set(color)
    visual.material.color.set(color)
    if (visual.flowMaterial) {
      visual.flowMaterial.color.set(color).lerp(EDGE_HIGHLIGHT_COLOR, 0.45)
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
    visual.labelSprite.position.set(point[0], point[1] + 0.28, point[2])
    visual.labelSprite.visible = true
  }

  private applyEdgeVisual(
    visual: EdgeVisual,
    edge: Flow3DEdge,
    points: Vec3[],
  ) {
    const sampled = sampleRoundedPath(points, LINE_CORNER_RADIUS)
    const positions = new Array<number>(sampled.length * 3)
    for (let index = 0; index < sampled.length; index += 1) {
      const point = sampled[index]!
      positions[index * 3] = point[0]
      positions[index * 3 + 1] = point[1]
      positions[index * 3 + 2] = point[2]
    }

    visual.line.geometry.dispose()
    const geometry = new LineGeometry()
    geometry.setPositions(positions)
    visual.line.geometry = geometry
    visual.line.userData = { kind: 'edge', id: edge.id }

    if (!visual.flowLine) {
      const flowMaterial = new LineMaterial({
        color: 0xffffff,
        linewidth: EDGE_FLOW_WIDTH,
        dashed: true,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
      flowMaterial.dashSize = FLOW_DASH_SIZE
      flowMaterial.gapSize = FLOW_GAP_SIZE
      flowMaterial.resolution.set(
        Math.max(1, this.container.clientWidth),
        Math.max(1, this.container.clientHeight),
      )
      const flowLine = new Line2(geometry, flowMaterial)
      flowLine.renderOrder = 3
      flowLine.userData = { kind: 'edge-flow' }
      this.edgesGroup.add(flowLine)
      visual.flowLine = flowLine
      visual.flowMaterial = flowMaterial
    } else {
      visual.flowLine.geometry = geometry
    }
    visual.flowLine!.computeLineDistances()

    this.applyEdgeColor(visual, edge)
    visual.points = points
    visual.colorType = edge.type
    this.syncEdgeLabel(visual, edge)
  }

  private syncEdges(
    state: Flow3DState,
    options: { force?: boolean; changes?: NodeGeometryChanges | null } = {},
  ) {
    const seen = new Set<string>()
    const force = Boolean(options.force)
    const changes = options.changes ?? null
    const gridSignature = `${state.grid.unit}|${state.grid.max[0]},${state.grid.max[1]},${state.grid.max[2]}`
    for (const edge of state.edges) {
      seen.add(edge.id)
      let visual = this.edgeVisuals.get(edge.id)
      if (!visual) {
        const color = flow3dEdgeColor(edge.type)
        const material = new LineMaterial({
          color,
          linewidth: EDGE_LINE_WIDTH,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        })
        material.resolution.set(
          Math.max(1, this.container.clientWidth),
          Math.max(1, this.container.clientHeight),
        )
        const line = new Line2(new LineGeometry(), material)
        line.userData = { kind: 'edge', id: edge.id }
        line.renderOrder = 2
        this.edgesGroup.add(line)
        visual = {
          line,
          material,
          baseColor: new THREE.Color(color),
          points: [],
          routeSignature: '',
          colorType: edge.type,
          flowLine: null,
          flowMaterial: null,
          labelSprite: null,
          labelMaterial: null,
          labelTexture: null,
          labelText: '',
          labelT: 0.5,
        }
        this.edgeVisuals.set(edge.id, visual)
      }
      const routeSignature = `${edge.id}|${edge.source}|${edge.sourceHandle ?? ''}|${edge.target}|${edge.targetHandle ?? ''}|${gridSignature}`
      let needsRoute = force || visual.routeSignature !== routeSignature
      if (!needsRoute && visual.points.length < 2) needsRoute = true
      if (!needsRoute && changes) {
        if (changes.ids.has(edge.source) || changes.ids.has(edge.target)) {
          needsRoute = true
        } else if (changes.boxes.length) {
          for (const box of changes.boxes) {
            if (polylineIntersectsBox(visual.points, box)) {
              needsRoute = true
              break
            }
          }
        }
      }
      if (needsRoute) {
        const path = buildEdgePath(edge, state.nodes, state.grid)
        if (!path || path.points.length < 2) {
          visual.points = []
          this.setEdgeVisible(visual, false)
        } else {
          this.applyEdgeVisual(visual, edge, path.points)
          this.setEdgeVisible(visual, true)
        }
        visual.routeSignature = routeSignature
      } else if (visual.colorType !== edge.type) {
        this.applyEdgeColor(visual, edge)
        visual.colorType = edge.type
      }
      this.syncEdgeLabel(visual, edge)
      if (visual.points.length >= 2) this.setEdgeVisible(visual, true)
    }
    for (const [id, visual] of this.edgeVisuals) {
      if (seen.has(id)) continue
      this.edgesGroup.remove(visual.line)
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
      const highlight = isSelected ? 0.28 : isHovered ? 0.14 : 0
      visual.material.color
        .copy(visual.baseColor)
        .lerp(EDGE_HIGHLIGHT_COLOR, highlight)
      visual.material.linewidth = isSelected
        ? EDGE_LINE_SELECTED_WIDTH
        : isHovered
          ? EDGE_LINE_HOVER_WIDTH
          : EDGE_LINE_WIDTH
      visual.material.opacity = isSelected ? 1 : 0.9
      if (visual.flowMaterial) {
        visual.flowMaterial.color
          .copy(visual.baseColor)
          .lerp(EDGE_HIGHLIGHT_COLOR, isSelected ? 0.55 : 0.45)
        visual.flowMaterial.linewidth = isSelected
          ? EDGE_FLOW_SELECTED_WIDTH
          : EDGE_FLOW_WIDTH
        visual.flowMaterial.opacity = isSelected ? 1 : 0.86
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

  private resizeTarget(state: Flow3DState): ResizeTarget | null {
    if (!state.resizeEnabled || state.readOnly) return null
    if (state.selected?.kind === 'node') {
      const selectedId = state.selected.id
      const selected = state.nodes.find((node) => node.id === selectedId)
      if (selected && isResizablePrimitive(selected.primitive)) {
        return { kind: 'node', node: selected }
      }
    }
    if (state.selected?.kind === 'frame') {
      const selectedId = state.selected.id
      const selected = state.frames.find((frame) => frame.id === selectedId)
      if (selected) return { kind: 'frame', frame: selected }
    }
    return null
  }

  private rebuildResizeHandlePool(target: ResizeTarget): void {
    this.resizeHandleSpecs.clear()
    if (target.kind === 'frame') {
      this.resizeCornerHandles.forEach((mesh, index) => {
        const signs = RESIZE_CORNERS[index]
        if (!signs) {
          mesh.visible = false
          return
        }
        const spec: ResizeHandleSpec = {
          kind: 'corner',
          targetKind: 'frame',
          targetId: target.frame.id,
          signs,
        }
        this.resizeHandleSpecs.set(mesh, spec)
        mesh.visible = true
      })
      this.resizeFaceHandles.forEach((mesh) => {
        mesh.visible = false
      })
      return
    }
    const node = target.node
    const isBox = node.primitive === 'box' || node.primitive === 'roundedBox'
    const isCylinder = node.primitive === 'cylinder'
    const corners = isBox ? RESIZE_CORNERS : []
    this.resizeCornerHandles.forEach((mesh, index) => {
      const signs = corners[index]
      if (!signs) {
        mesh.visible = false
        return
      }
      const spec: ResizeHandleSpec = {
        kind: 'corner',
        targetKind: 'node',
        targetId: node.id,
        signs,
      }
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
      const spec: ResizeHandleSpec = {
        kind: 'face',
        targetKind: 'node',
        targetId: node.id,
        face,
      }
      this.resizeHandleSpecs.set(mesh, spec)
      mesh.visible = true
    })
  }

  private positionResizeHandles(target: ResizeTarget): void {
    const box = target.kind === 'node' ? target.node : target.frame
    const isNode = target.kind === 'node'
    const isCylinder = isNode && target.node.primitive === 'cylinder'
    this.resizeCornerHandles.forEach((mesh) => {
      const spec = this.resizeHandleSpecs.get(mesh)
      if (!spec || spec.kind !== 'corner') {
        mesh.visible = false
        return
      }
      const signs = spec.signs
      mesh.position.set(
        box.x + signs.x * box.width / 2,
        box.y + signs.y * box.height / 2,
        box.z + signs.z * box.depth / 2,
      )
      const hovered = sameResizeSpec(spec, this.resizeHoveredHandle)
      mesh.material = hovered ? this.resizeHoverMaterial : this.resizeNormalMaterial
      mesh.scale.setScalar(hovered ? 1.35 : 1)
      mesh.visible = true
    })
    this.resizeFaceHandles.forEach((mesh) => {
      const spec = this.resizeHandleSpecs.get(mesh)
      if (!spec || spec.kind !== 'face' || !isNode) {
        mesh.visible = false
        return
      }
      const node = target.node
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

    const highlightFace = isNode ? this.resizeHighlightFace : null
    let showPlane = false
    let showCircle = false
    if (highlightFace && isNode) {
      if (isCylinder) {
        showCircle = highlightFace === '+y' || highlightFace === '-y'
      } else {
        showPlane = true
      }
    }
    if (this.resizePlaneHighlight) {
      this.resizePlaneHighlight.visible = showPlane
      if (showPlane && isNode) {
        const node = target.node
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
      if (showCircle && isNode) {
        const node = target.node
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
    const target = this.resizeTarget(state)
    if (!target) {
      this.resizeHandleKind = null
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
    const targetId = target.kind === 'node' ? target.node.id : target.frame.id
    const targetPrimitive = target.kind === 'node' ? target.node.primitive : null
    if (
      this.resizeHandleKind !== target.kind ||
      this.resizeHandleNodeId !== targetId ||
      this.resizeHandlePrimitive !== targetPrimitive
    ) {
      this.resizeHandleKind = target.kind
      this.resizeHandleNodeId = targetId
      this.resizeHandlePrimitive = targetPrimitive
      this.rebuildResizeHandlePool(target)
    }
    if (
      this.resizeHoveredHandle &&
      (this.resizeHoveredHandle.targetKind !== target.kind ||
        this.resizeHoveredHandle.targetId !== targetId)
    ) {
      this.resizeHoveredHandle = null
      this.resizeHighlightFace = null
    }
    if (
      target.kind === 'node' &&
      this.resizeHoveredHandle?.kind === 'corner' &&
      target.node.primitive === 'cylinder'
    ) {
      this.resizeHoveredHandle = null
      this.resizeHighlightFace = null
    }
    if (
      target.kind === 'node' &&
      this.resizeHoveredHandle?.kind === 'face' &&
      target.node.primitive === 'cylinder' &&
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
      if (spec.targetKind === 'node') {
        const visual = this.nodeVisuals.get(spec.targetId)
        if (visual) {
          const nodeHits = this.raycaster.intersectObject(visual.mesh, false)
          if (nodeHits[0] && hit.distance > nodeHits[0].distance + 0.2) continue
        }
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
      if (handleHit.targetKind === 'frame') {
        const frame = state.frames.find((item) => item.id === handleHit.targetId)
        if (frame) {
          const unchanged =
            this.resizeHoverNodeId === null &&
            this.resizeHandleKind === 'frame' &&
            this.resizeHandleNodeId === frame.id &&
            sameResizeSpec(this.resizeHoveredHandle, handleHit) &&
            this.hoveredFrameId === frame.id &&
            !this.hoveredNodeId &&
            !this.hoveredEdgeId &&
            !this.hoveredPort
          if (unchanged) {
            this.renderer.domElement.style.cursor = 'nwse-resize'
            return true
          }
          this.resizeHoverNodeId = null
          this.resizeHoveredHandle = handleHit
          this.resizeHighlightFace = null
          this.hoveredNodeId = null
          this.hoveredEdgeId = null
          this.hoveredFrameId = frame.id
          this.hoveredPort = null
          this.syncResizeHandles(state)
          this.updateSelectionVisuals(state)
          this.renderer.domElement.style.cursor = 'nwse-resize'
          return true
        }
      } else {
        const node = state.nodes.find((item) => item.id === handleHit.targetId)
        if (node) {
          const cursor =
            handleHit.kind === 'corner'
              ? 'nwse-resize'
              : this.resizeCursorForFace(handleHit.face, node.primitive)
          const unchanged =
            this.resizeHoverNodeId === node.id &&
            this.resizeHandleKind === 'node' &&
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
    }
    const nodeHit = this.pickNode()
    if (
      nodeHit &&
      state.selected?.kind === 'node' &&
      state.selected.id === nodeHit.id
    ) {
      const node = state.nodes.find((item) => item.id === nodeHit.id)
      if (node && isResizablePrimitive(node.primitive)) {
        const face = this.resizeFaceForHit(node, nodeHit.point)
        const faceSpec: ResizeHandleSpec | null = face
          ? { kind: 'face', targetKind: 'node', targetId: node.id, face }
          : null
        const cursor = face ? this.resizeCursorForFace(face, node.primitive) : 'pointer'
        const unchanged =
          this.resizeHoverNodeId === node.id &&
          this.resizeHandleKind === 'node' &&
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
    target: ResizeTarget,
    spec: ResizeHandleSpec,
    event: PointerEvent,
  ): void {
    const node = target.kind === 'node' ? target.node : null
    const frame = target.kind === 'frame' ? target.frame : null
    const box = node ?? frame!
    const anchor =
      spec.kind === 'corner' && frame
        ? buildFrameResizeAnchor(frame, spec.signs)
        : buildResizeAnchor(
            node!,
            spec.kind === 'corner'
              ? { kind: 'corner', signs: spec.signs }
              : { kind: 'face', face: spec.face },
          )
    const startSize: Vec3 = [box.width, box.height, box.depth]
    const startPosition: Vec3 = [box.x, box.y, box.z]
    const drag: ActiveResizeDrag = {
      kind: 'resize',
      targetKind: target.kind,
      targetId: target.kind === 'node' ? target.node.id : target.frame.id,
      spec,
      anchor,
      startNode: node,
      startFrame: frame,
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
        box.x + spec.signs.x * box.width / 2,
        box.y + spec.signs.y * box.height / 2,
        box.z + spec.signs.z * box.depth / 2,
      ]
      const direction = new THREE.Vector3()
      this.camera.getWorldDirection(direction)
      direction.normalize()
      drag.planeNormal = toVec3(direction)
    } else if (node && node.primitive === 'cylinder') {
      const faceCenter = portPoint(node, spec.face)
      drag.cylinderFaceSignY = faceSign(spec.face)
      const mapping = this.buildCylinderScreenMapping(faceCenter)
      drag.screenAxisDir = mapping.axisDir
      drag.screenAxisScale = mapping.axisScale
      drag.screenDiameterDir = mapping.diameterDir
      drag.screenDiameterScale = mapping.diameterScale
    } else if (node && spec.kind === 'face') {
      const axis = faceAxis(spec.face)
      const faceCenter = portPoint(node, spec.face)
      const axisVec = axisVector(axis)
      drag.lineOrigin = faceCenter
      drag.axisVector = axisVec
      drag.startAxisT = this.closestAxisParameter(this.raycaster.ray, faceCenter, axisVec)
    }
    if (node) {
      this.resizeHoverNodeId = node.id
      this.hoveredNodeId = node.id
      this.hoveredEdgeId = null
      this.hoveredFrameId = null
    } else if (frame) {
      this.resizeHoverNodeId = null
      this.hoveredNodeId = null
      this.hoveredEdgeId = null
      this.hoveredFrameId = frame.id
    }
    this.hoveredPort = null
    this.resizeHoveredHandle = spec
    this.resizeHighlightFace = spec.kind === 'face' ? spec.face : null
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
    if (this.resizeHandleKind === 'node' && this.resizeHandleNodeId === node.id) {
      this.positionResizeHandles({ kind: 'node', node: previewNode })
    }
  }

  private previewFrameResizeGeometry(
    frame: Flow3DFrame,
    position: Vec3,
    size: Vec3,
  ): void {
    const visual = this.frameVisuals.get(frame.id)
    if (!visual) return
    const previewFrame: Flow3DFrame = {
      ...frame,
      x: position[0],
      y: position[1],
      z: position[2],
      width: size[0],
      height: size[1],
      depth: size[2],
    }
    visual.visual.position.set(...position)
    visual.visual.scale.set(...size)
    visual.hit.position.set(...position)
    visual.hit.scale.set(...size)
    visual.labelSprite.position.set(
      position[0],
      position[1] + size[1] / 2 + 0.28,
      position[2],
    )
    if (this.resizeHandleKind === 'frame' && this.resizeHandleNodeId === frame.id) {
      this.positionResizeHandles({ kind: 'frame', frame: previewFrame })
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
      if (drag.cornerPoint && drag.planeNormal && drag.signs) {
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
    } else if (drag.startNode?.primitive === 'cylinder') {
      if (drag.screenAxisDir && drag.screenDiameterDir) {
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

    if (drag.targetKind === 'frame' && drag.startFrame) {
      const others = state.frames.filter((frame) => frame.id !== drag.targetId)
      const resolved = resolveAnchoredFrameResize(
        drag.startFrame,
        desired,
        drag.anchor,
        others,
        state.grid,
      )
      drag.lastPosition = resolved.position
      drag.lastSize = resolved.size
      this.previewFrameResizeGeometry(drag.startFrame, resolved.position, resolved.size)
      return
    }
    if (!drag.startNode) return
    const others = state.nodes.filter((node) => node.id !== drag.targetId)
    let resolved = resolveAnchoredResize(
      drag.startNode,
      desired,
      drag.anchor,
      others,
      state.grid,
    )
    const frameConstrained = constrainResizeToFrames(
      drag.startNode,
      resolved.position,
      resolved.size,
      drag.anchor,
      state.frames,
      state.grid,
    )
    const constrainedChanged =
      Math.abs(frameConstrained.position[0] - resolved.position[0]) > 1e-4 ||
      Math.abs(frameConstrained.position[1] - resolved.position[1]) > 1e-4 ||
      Math.abs(frameConstrained.position[2] - resolved.position[2]) > 1e-4 ||
      Math.abs(frameConstrained.size[0] - resolved.size[0]) > 1e-4 ||
      Math.abs(frameConstrained.size[1] - resolved.size[1]) > 1e-4 ||
      Math.abs(frameConstrained.size[2] - resolved.size[2]) > 1e-4
    if (constrainedChanged) {
      resolved = resolveAnchoredResize(
        drag.startNode,
        frameConstrained.size,
        drag.anchor,
        others,
        state.grid,
      )
    }
    drag.lastPosition = resolved.position
    drag.lastSize = resolved.size
    this.previewNodeResizeGeometry(drag.startNode, resolved.position, resolved.size)
  }

  private syncTransformControl() {
    const state = this.state
    if (!state || state.readOnly || state.resizeEnabled) {
      this.transformControls.detach()
      return
    }
    const selected = state.selected
    if (selected?.kind === 'node') {
      if (!state.moveEnabled && !state.scaleEnabled) {
        this.transformControls.detach()
        return
      }
      const visual = this.nodeVisuals.get(selected.id)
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
      return
    }
    if (selected?.kind === 'frame' && state.moveEnabled && !state.scaleEnabled) {
      const visual = this.frameVisuals.get(selected.id)
      if (!visual) {
        this.transformControls.detach()
        return
      }
      this.transformMode = 'translate'
      this.transformControls.attach(visual.hit)
      this.transformControls.setMode('translate')
      this.transformControls.showX = true
      this.transformControls.showY = true
      this.transformControls.showZ = true
      return
    }
    this.transformControls.detach()
  }

  private takeTransformStart() {
    const state = this.state
    const selected = state?.selected
    if (!state || !selected) return
    if (selected.kind === 'node') {
      const node = state.nodes.find((item) => item.id === selected.id)
      const visual = this.nodeVisuals.get(selected.id)
      if (!node || !visual) return
      this.transformStart = {
        kind: 'node',
        nodeId: node.id,
        position: [node.x, node.y, node.z],
        size: [node.width, node.height, node.depth],
        primitive: node.primitive,
      }
      this.transformLastLegal = [node.x, node.y, node.z]
      return
    }
    if (selected.kind === 'frame') {
      const frame = state.frames.find((item) => item.id === selected.id)
      const visual = this.frameVisuals.get(selected.id)
      if (!frame || !visual) return
      this.transformStart = {
        kind: 'frame',
        frameId: frame.id,
        position: [frame.x, frame.y, frame.z],
        size: [frame.width, frame.height, frame.depth],
      }
      this.transformLastLegal = [frame.x, frame.y, frame.z]
    }
  }

  private previewIncidentEdges(node: Flow3DNode): void {
    const state = this.state
    if (!state) return
    const nextNodes = state.nodes.map((item) => (item.id === node.id ? node : item))
    for (const edge of state.edges) {
      if (edge.source !== node.id && edge.target !== node.id) continue
      const visual = this.edgeVisuals.get(edge.id)
      if (!visual) continue
      const path = buildEdgePath(edge, nextNodes, state.grid)
      if (!path || path.points.length < 2) continue
      this.applyEdgeVisual(visual, edge, path.points)
      this.setEdgeVisible(visual, true)
    }
  }

  private controlSnapStep(grid: Flow3DGrid): number {
    return Math.max(0.02, grid.unit / 10)
  }

  private constrainTransformObject() {
    const start = this.transformStart
    const state = this.state
    if (!start || !state) return

    if (start.kind === 'frame') {
      const visual = this.frameVisuals.get(start.frameId)
      const frame = state.frames.find((item) => item.id === start.frameId)
      if (!visual || !frame) return
      const snapStep = this.controlSnapStep(state.grid)
      const proposed: Vec3 = [
        snapToGrid(visual.hit.position.x, snapStep),
        snapToGrid(visual.hit.position.y, snapStep),
        snapToGrid(visual.hit.position.z, snapStep),
      ]
      const resolved = resolveFrameMove(
        frame,
        proposed,
        state.frames,
        state.nodes,
        state.grid,
      )
      visual.hit.position.set(...resolved)
      visual.visual.position.set(...resolved)
      visual.labelSprite.position.set(
        resolved[0],
        resolved[1] + frame.height / 2 + 0.28,
        resolved[2],
      )
      const dx = resolved[0] - start.position[0]
      const dy = resolved[1] - start.position[1]
      const dz = resolved[2] - start.position[2]
      for (const node of state.nodes) {
        if (node.parentId !== frame.id) continue
        const nodeVisual = this.nodeVisuals.get(node.id)
        nodeVisual?.mesh.position.set(node.x + dx, node.y + dy, node.z + dz)
        nodeVisual?.labelSprite.position.set(node.x + dx, node.y + dy, node.z + dz)
      }
      this.transformLastLegal = resolved
      return
    }

    const visual = this.nodeVisuals.get(start.nodeId)
    if (!visual) return
    const node = state.nodes.find((item) => item.id === start.nodeId)
    if (!node) return

    if (this.transformMode === 'translate') {
      const snapStep = this.controlSnapStep(state.grid)
      const proposed: Vec3 = [
        snapToGrid(visual.mesh.position.x, snapStep),
        snapToGrid(visual.mesh.position.y, snapStep),
        snapToGrid(visual.mesh.position.z, snapStep),
      ]
      let resolved = resolveNodePosition(
        node,
        this.transformLastLegal ?? start.position,
        proposed,
        state.nodes,
        state.grid,
      )
      const frameSnapped = snapNodeToFrames(
        node,
        resolved,
        state.frames,
        state.grid,
        this.transformLastLegal ?? start.position,
      )
      if (
        Math.abs(frameSnapped[0] - resolved[0]) > 1e-4 ||
        Math.abs(frameSnapped[2] - resolved[2]) > 1e-4
      ) {
        resolved = resolveNodePosition(
          node,
          resolved,
          frameSnapped,
          state.nodes,
          state.grid,
        )
      }
      visual.mesh.position.set(...resolved)
      visual.labelSprite.position.set(resolved[0], resolved[1], resolved[2])
      this.transformLastLegal = resolved
      this.pendingEdgePreviewNode = {
        ...node,
        x: resolved[0],
        y: resolved[1],
        z: resolved[2],
      }
      return
    }

    // Scale constraints: box is free per-axis; other primitives scale uniformly.
    const rawScale: Vec3 = [
      visual.mesh.scale.x,
      visual.mesh.scale.y,
      visual.mesh.scale.z,
    ]
    let size: Vec3
    if (start.primitive === 'box' || start.primitive === 'roundedBox') {
      size = clampNodeSize(start.primitive, rawScale, state.grid)
    } else {
      const ratios = rawScale.map((value, index) => value / Math.max(0.0001, start.size[index]!))
      let chosen = 1
      for (const ratio of ratios) {
        if (Math.abs(ratio - 1) > Math.abs(chosen - 1)) chosen = ratio
      }
      const factor = Math.max(0.001, chosen)
      size = clampNodeSize(
        start.primitive,
        start.size.map((value) => value * factor) as Vec3,
        state.grid,
      )
    }
    visual.mesh.scale.set(...size)
    const tempNode: Flow3DNode = {
      ...node,
      width: size[0],
      height: size[1],
      depth: size[2],
    }
    const spriteSize = this.labelSpriteSize(tempNode, visual.labelAspect)
    visual.labelSprite.scale.set(spriteSize[0], spriteSize[1], 1)
    visual.labelSprite.position.set(visual.mesh.position.x, visual.mesh.position.y, visual.mesh.position.z)
    this.pendingEdgePreviewNode = tempNode
  }

  private commitTransform() {
    const start = this.transformStart
    const state = this.state
    this.transformStart = null
    this.pendingEdgePreviewNode = null
    if (!start || !state) return
    if (start.kind === 'frame') {
      const legal = this.transformLastLegal ?? start.position
      useFlow3DStore.getState().moveFrame(start.frameId, legal)
      this.syncState(useFlow3DStore.getState())
      return
    }
    const visual = this.nodeVisuals.get(start.nodeId)
    if (!visual) return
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
    this.syncState(useFlow3DStore.getState())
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

  private pickNode(): { id: string; point: Vec3 } | null {
    const meshes = [...this.nodeVisuals.values()].map((visual) => visual.mesh).filter((mesh) => mesh.visible)
    const hits = this.raycaster.intersectObjects(meshes, false)
    const hit = hits[0]
    if (!hit) return null
    const data = hit.object.userData as { id?: string }
    if (!data.id) return null
    return { id: data.id, point: toVec3(hit.point) }
  }

  private pickEdge(): { id: string } | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const pointerX = (this.pointer.x * 0.5 + 0.5) * rect.width
    const pointerY = (-this.pointer.y * 0.5 + 0.5) * rect.height
    const threshold = 8
    let bestId: string | null = null
    let bestDistance = threshold
    let bestDepth = Number.POSITIVE_INFINITY
    const projected = new THREE.Vector3()
    for (const [id, visual] of this.edgeVisuals) {
      if (!visual.line.visible || visual.points.length < 2) continue
      let minDistance = Number.POSITIVE_INFINITY
      let minDepth = Number.POSITIVE_INFINITY
      let previousX = 0
      let previousY = 0
      let previousDepth = 0
      let hasPrevious = false
      for (const point of visual.points) {
        projected.set(point[0], point[1], point[2]).project(this.camera)
        const x = (projected.x * 0.5 + 0.5) * rect.width
        const y = (-projected.y * 0.5 + 0.5) * rect.height
        const depth = projected.z
        if (hasPrevious) {
          const deltaX = x - previousX
          const deltaY = y - previousY
          const lengthSq = deltaX * deltaX + deltaY * deltaY
          let t =
            lengthSq > 1e-6
              ? ((pointerX - previousX) * deltaX + (pointerY - previousY) * deltaY) / lengthSq
              : 0
          t = clampNumber(t, 0, 1)
          const distance = Math.hypot(
            pointerX - (previousX + deltaX * t),
            pointerY - (previousY + deltaY * t),
          )
          if (distance < minDistance) {
            minDistance = distance
            minDepth = Math.min(previousDepth, depth)
          }
        }
        previousX = x
        previousY = y
        previousDepth = depth
        hasPrevious = true
      }
      if (
        minDistance <= threshold &&
        (minDistance < bestDistance - 0.01 ||
          (Math.abs(minDistance - bestDistance) <= 0.01 && minDepth < bestDepth))
      ) {
        bestId = id
        bestDistance = minDistance
        bestDepth = minDepth
      }
    }
    return bestId ? { id: bestId } : null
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
    this.completeFocusAnimation()
    if (this.viewHelper.handleClick(event)) {
      event.preventDefault()
      event.stopPropagation()
      this.focusAnimation = null
      this.controls.enabled = false
      this.renderer.domElement.style.cursor = 'default'
      return
    }
    this.updateRaycaster(event)

    const state = this.state
    this.controls.mouseButtons.LEFT = event.shiftKey ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE

    if (!state.readOnly && state.resizeEnabled) {
      const handleHit = this.pickResizeHandle()
      if (handleHit) {
        if (handleHit.targetKind === 'frame') {
          const frame = state.frames.find((item) => item.id === handleHit.targetId)
          if (frame) {
            event.preventDefault()
            event.stopPropagation()
            state.select({ kind: 'frame', id: frame.id })
            this.beginResizeDrag({ kind: 'frame', frame }, handleHit, event)
            return
          }
        } else {
          const node = state.nodes.find((item) => item.id === handleHit.targetId)
          if (node) {
            event.preventDefault()
            event.stopPropagation()
            state.select({ kind: 'node', id: node.id })
            this.beginResizeDrag({ kind: 'node', node }, handleHit, event)
            return
          }
        }
      }
      const nodeHit = this.pickNode()
      if (
        nodeHit &&
        state.selected?.kind === 'node' &&
        state.selected.id === nodeHit.id
      ) {
        const node = state.nodes.find((item) => item.id === nodeHit.id)
        if (node && isResizablePrimitive(node.primitive)) {
          const face = this.resizeFaceForHit(node, nodeHit.point)
          event.preventDefault()
          event.stopPropagation()
          this.ignoreNextClick = true
          state.select({ kind: 'node', id: node.id })
          if (face) {
            this.beginResizeDrag(
              { kind: 'node', node },
              { kind: 'face', targetKind: 'node', targetId: node.id, face },
              event,
            )
          }
          return
        }
      }
    }

    if (!state.readOnly) {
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
    }

    // Plain left press is owned by OrbitControls (rotate/pan). Selection is
    // resolved on click when the pointer did not move beyond the drag threshold.
    this.ignoreNextClick = false
    this.pointerDown = { x: event.clientX, y: event.clientY, blank: true }
    this.renderer.domElement.style.cursor = 'grabbing'
  }

  private readonly handleClick = (event: MouseEvent) => {
    if (this.disposed) return
    if ((event.target as Node | null) !== this.renderer.domElement) return
    if (this.ignoreNextClick) {
      this.ignoreNextClick = false
      this.pointerDown = null
      return
    }
    const down = this.pointerDown
    this.pointerDown = null
    if (!down) return
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4) return
    const state = this.state
    if (!state) return
    this.updateRaycaster(event)
    const nodeHit = this.pickNode()
    if (nodeHit) {
      state.select({ kind: 'node', id: nodeHit.id })
      return
    }
    const edgeHit = this.pickEdge()
    if (edgeHit) {
      state.select({ kind: 'edge', id: edgeHit.id })
      return
    }
    const frameHit = this.pickFrame()
    if (frameHit) {
      state.select({ kind: 'frame', id: frameHit.id })
      return
    }
    state.select(null)
  }

  private readonly handleContextMenu = (event: MouseEvent) => {
    if (this.disposed) return
    if ((event.target as Node | null) !== this.renderer.domElement) return
    event.preventDefault()
    if (!this.state) return
    if (this.activeDrag || this.transformDragging) {
      useFlow3DStore.getState().closeContextMenu()
      return
    }
    this.updateRaycaster(event)
    const nodeHit = this.pickNode()
    const edgeHit = nodeHit ? null : this.pickEdge()
    const frameHit = nodeHit || edgeHit ? null : this.pickFrame()
    const store = useFlow3DStore.getState()
    const target: { kind: 'node' | 'edge' | 'frame'; id: string } | null = nodeHit
      ? { kind: 'node', id: nodeHit.id }
      : edgeHit
        ? { kind: 'edge', id: edgeHit.id }
        : frameHit
          ? { kind: 'frame', id: frameHit.id }
          : null
    if (!target) {
      store.closeContextMenu()
      return
    }
    store.openContextMenu({ x: event.clientX, y: event.clientY, target })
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
    if (event.buttons !== 0) return

    if (state.resizeEnabled && this.handleResizeHover(state, event)) return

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
      this.renderer.domElement.style.cursor = 'pointer'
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
      this.renderer.domElement.style.cursor = 'pointer'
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
    this.renderer.domElement.style.cursor = 'grab'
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
      if (!this.transformDragging) {
        this.controls.enabled = true
        this.renderer.domElement.style.cursor =
          this.hoveredNodeId || this.hoveredEdgeId || this.hoveredFrameId
            ? 'pointer'
            : 'grab'
      }
      return
    }
    this.activeDrag = null
    const state = this.state
    if (drag.kind === 'resize') {
      this.controls.enabled = true
      this.renderer.domElement.style.cursor = 'default'
      if (drag.moved) {
        if (drag.targetKind === 'frame') {
          useFlow3DStore.getState().resizeFrameGeometry(
            drag.targetId,
            drag.lastPosition,
            drag.lastSize,
          )
        } else {
          useFlow3DStore.getState().resizeNodeGeometry(
            drag.targetId,
            drag.lastPosition,
            drag.lastSize,
          )
        }
      }
      this.syncState(useFlow3DStore.getState(), {
        forceNodes: true,
        forceFrames: true,
      })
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
        useFlow3DStore.getState().setPlacementHint(null)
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
          )
          if (id) this.syncState(useFlow3DStore.getState())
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
      if (visual) {
        visual.mesh.visible = true
        visual.labelSprite.visible = true
      }
      if (drag.moved && proxy && state) {
        useFlow3DStore.getState().moveNode(drag.nodeId, toVec3(proxy.position))
        this.syncState(useFlow3DStore.getState())
      } else {
        this.syncState(useFlow3DStore.getState())
      }
      return
    }
    if (drag.kind === 'frame') {
      this.controls.enabled = true
      this.renderer.domElement.style.cursor = 'default'
      if (drag.moved && drag.last) {
        useFlow3DStore.getState().moveFrame(drag.frameId, drag.last)
      }
      this.syncState(useFlow3DStore.getState())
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
      if (this.transformDragging) {
        this.transformControls.reset()
        this.transformDragging = false
        this.transformStart = null
        this.transformLastLegal = null
        this.pendingEdgePreviewNode = null
        this.transformControls.enabled = false
        this.controls.enabled = true
        this.renderer.domElement.style.cursor = 'grab'
        this.syncState(useFlow3DStore.getState(), {
          forceNodes: true,
          forceFrames: true,
          forceEdges: true,
        })
        useFlow3DStore.getState().clearCameraFocus()
        event.preventDefault()
        return
      }
      if (this.activeDrag) {
        this.cancelActiveDrag()
        useFlow3DStore.getState().clearCameraFocus()
        event.preventDefault()
        return
      }
      const state = this.state
      if (
        state?.selected ||
        state?.focusTarget ||
        state?.moveEnabled ||
        state?.scaleEnabled ||
        state?.resizeEnabled
      ) {
        state.select(null)
        useFlow3DStore.getState().clearCameraFocus()
        return
      }
      if (state?.contextMenu) {
        state.closeContextMenu()
        useFlow3DStore.getState().clearCameraFocus()
      }
    }
    if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      this.state &&
      !this.state.readOnly &&
      !(event.target instanceof HTMLInputElement) &&
      !(event.target instanceof HTMLTextAreaElement)
    ) {
      if (this.state.selected) {
        this.state.deleteSelection()
        this.syncState(useFlow3DStore.getState())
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
      useFlow3DStore.getState().setPlacementHint(null)
    } else if (drag.kind === 'resize') {
      this.resizeHoveredHandle = null
      this.resizeHighlightFace = null
      this.syncState(useFlow3DStore.getState(), {
        forceNodes: true,
        forceFrames: true,
        forceEdges: true,
      })
    } else if (drag.kind === 'frame') {
      this.syncState(useFlow3DStore.getState(), { forceNodes: true, forceFrames: true })
    }
    this.controls.enabled = true
    this.renderer.domElement.style.cursor = 'grab'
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
    useFlow3DStore.getState().setPlacementHint(null)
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

  private renderLoop = () => {
    if (this.disposed) return
    this.raf = window.requestAnimationFrame(this.renderLoop)
    if (document.hidden) return
    if (this.pendingEdgePreviewNode) {
      const node = this.pendingEdgePreviewNode
      this.pendingEdgePreviewNode = null
      this.previewIncidentEdges(node)
    }
    const now = performance.now()
    const delta = Math.min(0.05, Math.max(0, (now - this.lastFrameTime) / 1000))
    this.lastFrameTime = now
    const seconds = now / 1000
    for (const visual of this.edgeVisuals.values()) {
      if (!visual.flowMaterial) continue
      visual.flowMaterial.dashOffset = -(
        (seconds * FLOW_LINE_SPEED) %
        (FLOW_DASH_SIZE + FLOW_GAP_SIZE)
      )
    }
    if (this.focusAnimation) {
      const animation = this.focusAnimation
      const progress = clampNumber(
        (now - animation.startTime) / animation.duration,
        0,
        1,
      )
      const eased = 1 - Math.pow(1 - progress, 3)
      this.controls.target.lerpVectors(
        animation.fromTarget,
        animation.toTarget,
        eased,
      )
      this.camera.position.lerpVectors(
        animation.fromPosition,
        animation.toPosition,
        eased,
      )
      this.camera.lookAt(this.controls.target)
      if (progress >= 1) {
        this.focusAnimation = null
        this.controls.target.copy(animation.toTarget)
        this.camera.position.copy(animation.toPosition)
        if (!this.activeDrag && !this.transformDragging) {
          this.controls.enabled = true
        }
        this.controls.update()
        this.persistViewport()
      }
    } else if (this.viewHelper.animating) {
      this.viewHelper.update(delta)
      if (!this.viewHelper.animating) {
        this.controls.enabled = true
        this.controls.update()
        this.persistViewport()
      }
    } else {
      this.controls.update()
    }
    this.clampTarget()
    this.viewHelper.center.copy(this.controls.target)
    this.renderer.render(this.scene, this.camera)
    this.renderer.autoClear = false
    this.viewHelper.render(this.renderer)
    this.renderer.autoClear = true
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
    this.container.removeEventListener('contextmenu', this.handleContextMenu)
    window.removeEventListener('pointermove', this.handlePointerMove, true)
    window.removeEventListener('pointerup', this.handlePointerUp, true)
    window.removeEventListener('keydown', this.handleKeyDown, true)
    this.transformControls.detach()
    this.transformControls.dispose()
    this.controls.dispose()
    this.viewHelper.dispose()
    useFlow3DStore.getState().setPlacementHint(null)
    for (const visual of this.nodeVisuals.values()) {
      visual.material.dispose()
      visual.labelMaterial.dispose()
      visual.labelTexture.dispose()
    }
    for (const visual of this.frameVisuals.values()) {
      visual.hit.geometry.dispose()
      visual.material.dispose()
      visual.labelMaterial.dispose()
      visual.labelTexture.dispose()
      ;(visual.hit.material as THREE.Material).dispose()
    }
    for (const visual of this.edgeVisuals.values()) {
      this.edgesGroup.remove(visual.line)
      this.clearEdgeLabel(visual)
      this.clearEdgeContent(visual)
      visual.material.dispose()
    }
    for (const geometry of this.geometries.values()) geometry.dispose()
    this.frameLineGeometry.dispose()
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
