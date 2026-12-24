import { EdgeLabelRenderer, useReactFlow } from '@xyflow/react'
import clsx from 'clsx'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { nearestPointOnPath, pointAtPathT } from '../lib/flowEdgePath'
import { useFlowReadOnly } from '../model/flowReadOnly'
import { useActivityStore } from '../store/activityStore'

export interface FlowEdgeLabelProps {
  edgeId: string
  path: string
  label: ReactNode
  fallbackX: number
  fallbackY: number
  labelT?: number
}

/** HTML edge label positioned as a normalized fraction along the edge path and draggable along it. */
export function FlowEdgeLabel({
  edgeId,
  path,
  label,
  fallbackX,
  fallbackY,
  labelT,
}: FlowEdgeLabelProps) {
  const readOnly = useFlowReadOnly()
  const { screenToFlowPosition } = useReactFlow()
  const [dragT, setDragT] = useState<number | null>(null)
  const dragTRef = useRef<number | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)
  const t = dragT ?? labelT ?? 0.5
  const point = pointAtPathT(path, t) ?? { x: fallbackX, y: fallbackY }

  useEffect(() => {
    return () => {
      cleanupRef.current?.()
      cleanupRef.current = null
    }
  }, [])

  function startDrag(event: ReactPointerEvent<HTMLDivElement>) {
    event.stopPropagation()
    if (readOnly) return
    event.preventDefault()
    const initialT = t
    dragTRef.current = initialT
    setDragT(initialT)

    const updateFromPointer = (clientX: number, clientY: number) => {
      const flowPoint = screenToFlowPosition({ x: clientX, y: clientY })
      const nearest = nearestPointOnPath(path, flowPoint)
      if (!nearest) return
      dragTRef.current = nearest.t
      setDragT(nearest.t)
    }
    const onMove = (moveEvent: PointerEvent) => {
      updateFromPointer(moveEvent.clientX, moveEvent.clientY)
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onCancel, true)
    }
    const finish = (upEvent?: PointerEvent) => {
      cleanup()
      cleanupRef.current = null
      if (upEvent) updateFromPointer(upEvent.clientX, upEvent.clientY)
      const finalT = dragTRef.current
      dragTRef.current = null
      setDragT(null)
      if (finalT !== null) {
        useActivityStore.getState().setEdgeLabelT(edgeId, finalT)
      }
    }
    const onUp = (upEvent: PointerEvent) => finish(upEvent)
    const onCancel = () => finish()
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onCancel, true)
    cleanupRef.current = cleanup
  }

  return (
    <EdgeLabelRenderer>
      <div
        className={clsx('flow-edge-label', dragT !== null && 'dragging')}
        data-edge-id={edgeId}
        style={{
          transform: `translate(-50%, -50%) translate(${point.x}px, ${point.y}px)`,
        }}
        onPointerDown={startDrag}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {label}
      </div>
    </EdgeLabelRenderer>
  )
}
