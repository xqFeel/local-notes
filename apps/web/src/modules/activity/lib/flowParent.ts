export interface FrameDropTarget {
  id: string
  x: number
  y: number
  width: number
  height: number
}

export interface FrameDropInput {
  frames: readonly FrameDropTarget[]
  parentId?: string
  absoluteX: number
  absoluteY: number
  width: number
  height: number
  detachDistance?: number
}

export type FrameDropResolution =
  | {
      kind: 'keep' | 'attach' | 'snap-back'
      frameId: string
      x: number
      y: number
    }
  | { kind: 'detach'; x: number; y: number }

export const FRAME_CHILD_INSET = 16
export const FRAME_CHILD_TOP = 56
export const FRAME_CHILD_BOTTOM = 10
/** A parented node snaps back into its frame until this gap is exceeded. */
export const FRAME_DETACH_DISTANCE = 24
/** Clearance kept when a node is pushed off a frame boundary. */
export const FRAME_OUTSIDE_GAP = 8

function containsBox(
  frame: FrameDropTarget,
  box: { x: number; y: number; width: number; height: number },
): boolean {
  const tolerance = 0.01
  return (
    box.x >= frame.x - tolerance &&
    box.y >= frame.y - tolerance &&
    box.x + box.width <= frame.x + frame.width + tolerance &&
    box.y + box.height <= frame.y + frame.height + tolerance
  )
}

function gapToFrame(
  frame: FrameDropTarget,
  box: { x: number; y: number; width: number; height: number },
): number {
  const dx =
    box.x >= frame.x + frame.width
      ? box.x - (frame.x + frame.width)
      : frame.x >= box.x + box.width
        ? frame.x - (box.x + box.width)
        : 0
  const dy =
    box.y >= frame.y + frame.height
      ? box.y - (frame.y + frame.height)
      : frame.y >= box.y + box.height
        ? frame.y - (box.y + box.height)
        : 0
  return Math.hypot(dx, dy)
}

function touchesOrOverlapsFrame(
  frame: FrameDropTarget,
  box: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    box.x < frame.x + frame.width &&
    box.x + box.width > frame.x &&
    box.y < frame.y + frame.height &&
    box.y + box.height > frame.y
  )
}

function overlapsAnyFrame(
  frames: readonly FrameDropTarget[],
  box: { x: number; y: number; width: number; height: number },
): boolean {
  return frames.some((frame) => touchesOrOverlapsFrame(frame, box))
}

/**
 * Push a node that overlaps a frame boundary clear of every frame, choosing
 * the nearest outside position on one of the overlapping frames' four sides.
 */
function ejectFromFrames(
  frames: readonly FrameDropTarget[],
  box: { x: number; y: number; width: number; height: number },
  rawX: number,
  rawY: number,
): { x: number; y: number } | null {
  const overlapping = frames.filter((frame) => touchesOrOverlapsFrame(frame, box))
  if (!overlapping.length) return null
  const gap = FRAME_OUTSIDE_GAP
  const centerX = rawX + box.width / 2
  const centerY = rawY + box.height / 2
  let best: { x: number; y: number } | null = null
  let bestPriority = Number.POSITIVE_INFINITY
  let fallback: { x: number; y: number } | null = null
  let fallbackPriority = Number.POSITIVE_INFINITY
  for (const frame of overlapping) {
    const candidates = [
      {
        x: frame.x - gap - box.width,
        y: rawY,
        priority: Math.abs(centerX - frame.x),
      },
      {
        x: frame.x + frame.width + gap,
        y: rawY,
        priority: Math.abs(frame.x + frame.width - centerX),
      },
      {
        x: rawX,
        y: frame.y - gap - box.height,
        priority: Math.abs(centerY - frame.y),
      },
      {
        x: rawX,
        y: frame.y + frame.height + gap,
        priority: Math.abs(frame.y + frame.height - centerY),
      },
    ]
    for (const candidate of candidates) {
      if (candidate.priority < fallbackPriority) {
        fallback = candidate
        fallbackPriority = candidate.priority
      }
      const candidateBox = { ...candidate, width: box.width, height: box.height }
      if (overlapsAnyFrame(frames, candidateBox)) continue
      if (candidate.priority < bestPriority) {
        best = candidate
        bestPriority = candidate.priority
      }
    }
  }
  return best ?? fallback
}

export function clampNodeInFrame(
  frame: FrameDropTarget,
  absoluteX: number,
  absoluteY: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const relativeX = absoluteX - frame.x
  const relativeY = absoluteY - frame.y
  const maxX = frame.width - width - FRAME_CHILD_INSET
  const maxY = frame.height - height - FRAME_CHILD_BOTTOM
  return {
    x:
      maxX >= FRAME_CHILD_INSET
        ? Math.min(Math.max(relativeX, FRAME_CHILD_INSET), maxX)
        : Math.max(0, Math.min(relativeX, frame.width - width)),
    y:
      maxY >= FRAME_CHILD_TOP
        ? Math.min(Math.max(relativeY, FRAME_CHILD_TOP), maxY)
        : Math.max(0, Math.min(relativeY, frame.height - height)),
  }
}

function findContainingFrame(
  frames: readonly FrameDropTarget[],
  box: { x: number; y: number; width: number; height: number },
): FrameDropTarget | undefined {
  let best: FrameDropTarget | undefined
  let bestArea = Number.POSITIVE_INFINITY
  for (const frame of frames) {
    if (!containsBox(frame, box)) continue
    const area = frame.width * frame.height
    if (area < bestArea) {
      best = frame
      bestArea = area
    }
  }
  return best
}

/**
 * Resolve frame membership after a node drag:
 * - an outside node attaches only when its whole box is inside a frame;
 * - a parented node stays while it is inside or close to its frame edge and
 *   snaps back inside; only a drag beyond the detach distance removes it.
 */
export function resolveFrameDrop(input: FrameDropInput): FrameDropResolution {
  const box = {
    x: input.absoluteX,
    y: input.absoluteY,
    width: input.width,
    height: input.height,
  }
  const containing = findContainingFrame(input.frames, box)
  if (containing) {
    if (containing.id === input.parentId) {
      return {
        kind: 'keep',
        frameId: containing.id,
        x: input.absoluteX - containing.x,
        y: input.absoluteY - containing.y,
      }
    }
    const clamped = clampNodeInFrame(
      containing,
      input.absoluteX,
      input.absoluteY,
      input.width,
      input.height,
    )
    return { kind: 'attach', frameId: containing.id, ...clamped }
  }

  if (input.parentId) {
    const source = input.frames.find((frame) => frame.id === input.parentId)
    if (source) {
      const distance = input.detachDistance ?? FRAME_DETACH_DISTANCE
      if (gapToFrame(source, box) <= distance) {
        const clamped = clampNodeInFrame(
          source,
          input.absoluteX,
          input.absoluteY,
          input.width,
          input.height,
        )
        return { kind: 'snap-back', frameId: source.id, ...clamped }
      }
    }
  }

  const ejected = ejectFromFrames(
    input.frames,
    box,
    input.absoluteX,
    input.absoluteY,
  )
  if (ejected) {
    return { kind: 'detach', x: ejected.x, y: ejected.y }
  }
  return { kind: 'detach', x: input.absoluteX, y: input.absoluteY }
}
