export interface StoredFlowViewport {
  x: number
  y: number
  zoom: number
  savedAt: number
}

export interface ViewportBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

const VIEWPORT_PREFIX = 'local-notes.flow-viewport:'
const MINIMAP_KEY = 'local-notes.flow-minimap'
const MIN_ZOOM = 0.2
const MAX_ZOOM = 2
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

function browserStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function isValidViewport(value: unknown): value is StoredFlowViewport {
  if (!value || typeof value !== 'object') return false
  const viewport = value as Partial<StoredFlowViewport>
  return (
    typeof viewport.x === 'number' &&
    Number.isFinite(viewport.x) &&
    typeof viewport.y === 'number' &&
    Number.isFinite(viewport.y) &&
    typeof viewport.zoom === 'number' &&
    Number.isFinite(viewport.zoom) &&
    viewport.zoom >= MIN_ZOOM &&
    viewport.zoom <= MAX_ZOOM &&
    typeof viewport.savedAt === 'number' &&
    Number.isFinite(viewport.savedAt)
  )
}

export function readFlowViewport(scope: string): StoredFlowViewport | null {
  const storage = browserStorage()
  if (!storage) return null
  try {
    const key = `${VIEWPORT_PREFIX}${scope}`
    const raw = storage.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!isValidViewport(parsed) || Date.now() - parsed.savedAt > MAX_AGE_MS) {
      storage.removeItem(key)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function writeFlowViewport(
  scope: string,
  viewport: { x: number; y: number; zoom: number },
): void {
  const stored: StoredFlowViewport = {
    x: viewport.x,
    y: viewport.y,
    zoom: viewport.zoom,
    savedAt: Date.now(),
  }
  if (!isValidViewport(stored)) return
  const storage = browserStorage()
  if (!storage) return
  try {
    storage.setItem(`${VIEWPORT_PREFIX}${scope}`, JSON.stringify(stored))
  } catch {
    // Storage can be unavailable or full; viewport persistence stays optional.
  }
}

/** Whether the saved viewport still shows some part of the current flow. */
export function viewportOverlapsBounds(
  viewport: { x: number; y: number; zoom: number },
  canvasSize: { width: number; height: number },
  bounds: ViewportBounds,
): boolean {
  if (canvasSize.width <= 0 || canvasSize.height <= 0) return false
  const padding = 80
  const left = -viewport.x / viewport.zoom - padding
  const top = -viewport.y / viewport.zoom - padding
  const right = (canvasSize.width - viewport.x) / viewport.zoom + padding
  const bottom = (canvasSize.height - viewport.y) / viewport.zoom + padding
  return !(
    right < bounds.minX ||
    left > bounds.maxX ||
    bottom < bounds.minY ||
    top > bounds.maxY
  )
}

export function readMinimapOpen(): boolean {
  const storage = browserStorage()
  if (!storage) return false
  try {
    return storage.getItem(MINIMAP_KEY) === '1'
  } catch {
    return false
  }
}

export function writeMinimapOpen(open: boolean): void {
  const storage = browserStorage()
  if (!storage) return
  try {
    if (open) storage.setItem(MINIMAP_KEY, '1')
    else storage.removeItem(MINIMAP_KEY)
  } catch {
    // Optional UI preference; ignore storage failures.
  }
}
