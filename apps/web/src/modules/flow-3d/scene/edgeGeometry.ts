import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { clampNumber, type Vec3 } from '../model/geometry'

export const PIPE_RADIUS = 0.08
export const LINE_RADIUS = 0.032
export const PIPE_FLOW_RADIUS = PIPE_RADIUS + 0.008
export const LINE_FLOW_RADIUS = LINE_RADIUS + 0.024
export const LINE_CORNER_RADIUS = 0.16
export const FLOW_TILE_SPACING = 0.9

export class PolylineCurve3 extends THREE.Curve<THREE.Vector3> {
  private readonly points: THREE.Vector3[]
  private readonly lengths: number[]
  private readonly totalLength: number

  constructor(points: Vec3[]) {
    super()
    this.points = points.map((point) => new THREE.Vector3(...point))
    const lengths = [0]
    let total = 0
    for (let index = 1; index < this.points.length; index += 1) {
      total += this.points[index]!.distanceTo(this.points[index - 1]!)
      lengths.push(total)
    }
    this.lengths = lengths
    this.totalLength = total
  }

  override getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const target = optionalTarget
    if (!this.points.length) return target.set(0, 0, 0)
    if (this.points.length === 1 || this.totalLength <= 1e-9) {
      return target.copy(this.points[0]!)
    }
    const distance = clampNumber(t, 0, 1) * this.totalLength
    let low = 1
    let high = this.lengths.length - 1
    while (low < high) {
      const mid = (low + high) >> 1
      if (this.lengths[mid]! < distance) low = mid + 1
      else high = mid
    }
    const index = low
    const segmentStart = this.lengths[index - 1]!
    const segmentLength = this.lengths[index]! - segmentStart
    const alpha =
      segmentLength > 1e-9 ? clampNumber((distance - segmentStart) / segmentLength, 0, 1) : 0
    return target
      .copy(this.points[index - 1]!)
      .lerp(this.points[index]!, alpha)
  }
}

export function createPolylineCurve(points: Vec3[]): PolylineCurve3 {
  return new PolylineCurve3(points)
}

/** Builds a curve with softly rounded orthogonal corners for thin lines. */
export function createRoundedCurve(
  points: Vec3[],
  radius: number,
): THREE.Curve<THREE.Vector3> {
  const vectors: THREE.Vector3[] = []
  for (const point of points) {
    const next = new THREE.Vector3(...point)
    if (!vectors.length || next.distanceTo(vectors[vectors.length - 1]!) > 1e-4) {
      vectors.push(next)
    }
  }
  if (vectors.length < 3) return new PolylineCurve3(points)

  const path = new THREE.CurvePath<THREE.Vector3>()
  let segmentStart = vectors[0]!
  for (let index = 1; index < vectors.length - 1; index += 1) {
    const previous = vectors[index - 1]!
    const current = vectors[index]!
    const next = vectors[index + 1]!
    const incoming = current.clone().sub(previous)
    const outgoing = next.clone().sub(current)
    const incomingLength = incoming.length()
    const outgoingLength = outgoing.length()
    if (incomingLength < 1e-4 || outgoingLength < 1e-4) continue
    const trim = Math.min(
      radius,
      incomingLength * 0.42,
      outgoingLength * 0.42,
    )
    if (trim < 1e-3) {
      path.add(new THREE.LineCurve3(segmentStart, current))
      segmentStart = current
      continue
    }
    const cornerStart = current
      .clone()
      .addScaledVector(incoming.normalize(), -trim)
    const cornerEnd = current.clone().addScaledVector(outgoing.normalize(), trim)
    if (segmentStart.distanceTo(cornerStart) > 1e-4) {
      path.add(new THREE.LineCurve3(segmentStart.clone(), cornerStart))
    }
    path.add(new THREE.QuadraticBezierCurve3(cornerStart, current.clone(), cornerEnd))
    segmentStart = cornerEnd
  }
  const last = vectors[vectors.length - 1]!
  if (segmentStart.distanceTo(last) > 1e-4) {
    path.add(new THREE.LineCurve3(segmentStart.clone(), last.clone()))
  }
  if (!path.curves.length) return new PolylineCurve3(points)
  return path
}

export function createTubeGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  radius: number,
  radialSegments: number,
  length: number,
): THREE.TubeGeometry {
  const tubularSegments = Math.max(8, Math.min(256, Math.ceil(length / 0.16)))
  return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false)
}

function cylindricalPart(
  radius: number,
  length: number,
  center: THREE.Vector3,
  direction: THREE.Vector3,
  radialSegments = 12,
): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(
    radius,
    radius,
    Math.max(0.001, length),
    radialSegments,
    1,
    false,
  )
  const quaternion = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    direction.clone().normalize(),
  )
  const matrix = new THREE.Matrix4().compose(
    center,
    quaternion,
    new THREE.Vector3(1, 1, 1),
  )
  geometry.applyMatrix4(matrix)
  return geometry
}

/**
 * Merged pipe body: straight cylinders, ball elbows at right-angle turns and
 * flanges near both ports, giving a mechanical pipe look instead of a fat line.
 */
export function createPipeGeometry(points: Vec3[], radius: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const vectors = points.map((point) => new THREE.Vector3(...point))
  const directions: THREE.Vector3[] = []

  for (let index = 0; index < vectors.length - 1; index += 1) {
    const start = vectors[index]!
    const end = vectors[index + 1]!
    const delta = end.clone().sub(start)
    const length = delta.length()
    if (length < 1e-4) continue
    const direction = delta.clone().normalize()
    directions.push(direction)
    const midpoint = start.clone().add(end).multiplyScalar(0.5)
    parts.push(cylindricalPart(radius, length, midpoint, direction, 14))
  }

  for (let index = 1; index < vectors.length - 1; index += 1) {
    const joint = new THREE.SphereGeometry(radius * 1.05, 14, 10)
    joint.translate(vectors[index]!.x, vectors[index]!.y, vectors[index]!.z)
    parts.push(joint)
  }

  if (vectors.length >= 2) {
    const first = vectors[0]!
    const last = vectors[vectors.length - 1]!
    const firstDirection = directions[0]
    const lastDirection = directions[directions.length - 1]
    const firstLength = first.distanceTo(vectors[1]!)
    const lastLength = vectors[vectors.length - 2]!.distanceTo(last)
    if (firstDirection && firstLength > 0.2) {
      const center = first.clone().addScaledVector(firstDirection, 0.07)
      parts.push(cylindricalPart(radius * 1.4, 0.075, center, firstDirection, 16))
    }
    if (lastDirection && lastLength > 0.2) {
      const center = last.clone().addScaledVector(lastDirection, -0.07)
      parts.push(cylindricalPart(radius * 1.4, 0.075, center, lastDirection, 16))
    }
  }

  if (!parts.length) return new THREE.BufferGeometry()
  if (parts.length === 1) return parts[0]!
  const merged = mergeGeometries(parts, false)
  for (const part of parts) part.dispose()
  return merged ?? new THREE.BufferGeometry()
}

/** Directional glow pattern repeated around and along a tube. */
export function createFlowTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 32
  const context = canvas.getContext('2d')
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.lineWidth = 6
    context.strokeStyle = '#ffffff'
    context.shadowColor = 'rgba(255, 255, 255, 0.9)'
    context.shadowBlur = 6
    context.beginPath()
    context.moveTo(22, 7)
    context.lineTo(42, 16)
    context.lineTo(22, 25)
    context.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  texture.anisotropy = Math.min(8, Math.max(1, maxAnisotropy))
  return texture
}
