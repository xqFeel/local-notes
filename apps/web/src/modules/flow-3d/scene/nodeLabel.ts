import * as THREE from 'three'

const LOGICAL_FONT_SIZE = 42
const LOGICAL_LINE_HEIGHT = 50
const LOGICAL_PADDING = 16
const LOGICAL_MAX_WIDTH = 300
const LOGICAL_MAX_LINES = 3
const PIXEL_RATIO = 2

export interface NodeLabelTexture {
  texture: THREE.CanvasTexture
  aspect: number
}

function wrapLabel(context: CanvasRenderingContext2D, label: string): string[] {
  const lines: string[] = []
  const paragraphs = label.split(/\r?\n/)
  for (const paragraph of paragraphs) {
    if (!paragraph) {
      lines.push('')
      continue
    }
    let line = ''
    for (const char of Array.from(paragraph)) {
      const candidate = line + char
      if (line && context.measureText(candidate).width > LOGICAL_MAX_WIDTH) {
        lines.push(line)
        line = char
      } else {
        line = candidate
      }
    }
    if (line) lines.push(line)
  }
  if (!lines.length) lines.push('')
  if (lines.length > LOGICAL_MAX_LINES) {
    const trimmed = lines.slice(0, LOGICAL_MAX_LINES)
    trimmed[LOGICAL_MAX_LINES - 1] = `${trimmed[LOGICAL_MAX_LINES - 1]!.replace(/\s+$/, '')}…`
    return trimmed
  }
  return lines
}

/** Canvas-backed label texture that will be mounted on a camera-facing sprite. */
export function createNodeLabelTexture(
  label: string,
  maxAnisotropy: number,
): NodeLabelTexture {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  const font = `700 ${LOGICAL_FONT_SIZE}px "Microsoft YaHei", "PingFang SC", "Segoe UI", system-ui, sans-serif`
  if (!context) {
    const texture = new THREE.CanvasTexture(canvas)
    return { texture, aspect: 2 }
  }
  context.font = font
  const lines = wrapLabel(context, label.trim() || ' ')
  let contentWidth = 0
  for (const line of lines) {
    contentWidth = Math.max(contentWidth, context.measureText(line || ' ').width)
  }
  const logicalWidth = Math.max(
    64,
    Math.ceil(contentWidth + LOGICAL_PADDING * 2),
  )
  const logicalHeight = Math.max(
    LOGICAL_LINE_HEIGHT + LOGICAL_PADDING * 2,
    lines.length * LOGICAL_LINE_HEIGHT + LOGICAL_PADDING * 2,
  )
  canvas.width = Math.ceil(logicalWidth * PIXEL_RATIO)
  canvas.height = Math.ceil(logicalHeight * PIXEL_RATIO)
  context.scale(PIXEL_RATIO, PIXEL_RATIO)
  context.font = font
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.lineJoin = 'round'
  context.strokeStyle = 'rgba(8, 15, 30, 0.92)'
  context.lineWidth = 8
  context.fillStyle = '#f8fafc'
  context.shadowColor = 'rgba(8, 15, 30, 0.8)'
  context.shadowBlur = 6
  lines.forEach((line, index) => {
    const y =
      LOGICAL_PADDING +
      LOGICAL_LINE_HEIGHT * index +
      LOGICAL_LINE_HEIGHT / 2
    if (line) {
      context.strokeText(line, logicalWidth / 2, y)
      context.fillText(line, logicalWidth / 2, y)
    }
  })
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  texture.anisotropy = Math.min(8, Math.max(1, maxAnisotropy))
  return { texture, aspect: logicalWidth / logicalHeight }
}
