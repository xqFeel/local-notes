import { activityNodeSize, type ActivityEdge, type ActivityFrame, type ActivityNode } from '../store/activityStore'

export type ConnectHandle =
  | 'connect-top'
  | 'connect-right'
  | 'connect-bottom'
  | 'connect-left'

export interface AlignBox {
  x: number
  y: number
  w: number
  h: number
}

const CONNECT_HANDLES: ConnectHandle[] = [
  'connect-top',
  'connect-right',
  'connect-bottom',
  'connect-left',
]

const OPPOSITE_HANDLE: Record<ConnectHandle, ConnectHandle> = {
  'connect-top': 'connect-bottom',
  'connect-right': 'connect-left',
  'connect-bottom': 'connect-top',
  'connect-left': 'connect-right',
}

export function sourceHandleOf(handle?: string): ConnectHandle {
  if (handle === 'no') return 'connect-right'
  if (handle === 'yes' || handle === 'out' || !handle) return 'connect-bottom'
  return isConnectHandle(handle) ? handle : 'connect-bottom'
}

export function targetHandleOf(handle?: string): ConnectHandle {
  if (handle === 'in' || !handle) return 'connect-top'
  return isConnectHandle(handle) ? handle : 'connect-top'
}

function isConnectHandle(value: string | undefined): value is ConnectHandle {
  return Boolean(value) && CONNECT_HANDLES.includes(value as ConnectHandle)
}

function explicitSourceHandle(handle?: string): ConnectHandle | null {
  if (!handle) return null
  if (handle === 'yes' || handle === 'out') return 'connect-bottom'
  if (handle === 'no') return 'connect-right'
  return isConnectHandle(handle) ? handle : null
}

function explicitTargetHandle(handle?: string): ConnectHandle | null {
  if (!handle) return null
  if (handle === 'in') return 'connect-top'
  return isConnectHandle(handle) ? handle : null
}

export function nodeAbsoluteBox(
  node: ActivityNode,
  frame?: ActivityFrame,
): AlignBox {
  const size = activityNodeSize(node)
  return {
    x: (frame?.x ?? 0) + node.x,
    y: (frame?.y ?? 0) + node.y,
    w: size.width,
    h: size.height,
  }
}

/** Deterministic nearest-side pair for a node-to-node connection. */
export function resolveNearestHandles(
  sourceBox: AlignBox,
  targetBox: AlignBox,
): { sourceHandle: ConnectHandle; targetHandle: ConnectHandle } {
  const sourceCenterX = sourceBox.x + sourceBox.w / 2
  const sourceCenterY = sourceBox.y + sourceBox.h / 2
  const targetCenterX = targetBox.x + targetBox.w / 2
  const targetCenterY = targetBox.y + targetBox.h / 2
  const dx = targetCenterX - sourceCenterX
  const dy = targetCenterY - sourceCenterY
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { sourceHandle: 'connect-right', targetHandle: 'connect-left' }
      : { sourceHandle: 'connect-left', targetHandle: 'connect-right' }
  }
  return dy >= 0
    ? { sourceHandle: 'connect-bottom', targetHandle: 'connect-top' }
    : { sourceHandle: 'connect-top', targetHandle: 'connect-bottom' }
}

/**
 * Keep explicitly specified handles (including legacy yes/no/in/out values),
 * and fill only missing handles from geometry. Never mutates the stored edge.
 */
export function resolveEdgeHandles(
  edge: Pick<ActivityEdge, 'sourceHandle' | 'targetHandle'>,
  sourceBox: AlignBox | undefined,
  targetBox: AlignBox | undefined,
): { sourceHandle: ConnectHandle; targetHandle: ConnectHandle } {
  const explicitSource = explicitSourceHandle(edge.sourceHandle)
  const explicitTarget = explicitTargetHandle(edge.targetHandle)

  if (explicitSource && explicitTarget) {
    return { sourceHandle: explicitSource, targetHandle: explicitTarget }
  }

  if (sourceBox && targetBox) {
    const auto = resolveNearestHandles(sourceBox, targetBox)
    if (explicitSource) {
      return { sourceHandle: explicitSource, targetHandle: OPPOSITE_HANDLE[explicitSource] }
    }
    if (explicitTarget) {
      return { sourceHandle: OPPOSITE_HANDLE[explicitTarget], targetHandle: explicitTarget }
    }
    return auto
  }

  return {
    sourceHandle: explicitSource ?? sourceHandleOf(edge.sourceHandle),
    targetHandle: explicitTarget ?? targetHandleOf(edge.targetHandle),
  }
}
