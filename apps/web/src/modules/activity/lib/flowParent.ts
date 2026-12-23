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

  return { kind: 'detach', x: input.absoluteX, y: input.absoluteY }
}
