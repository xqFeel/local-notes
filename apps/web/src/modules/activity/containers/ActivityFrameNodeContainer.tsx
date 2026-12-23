import { NodeResizer, useReactFlow, type NodeProps } from '@xyflow/react'
import { useRef } from 'react'
import { FrameNodeView } from '../components/FrameNodeView'
import { snapResizeRect, type ResizeSnapResult } from '../lib/flowResizeSnap'
import { useFlowInteraction } from '../model/flowInteraction'
import { getFrameById, useActivityStore } from '../store/activityStore'
import type { FrameFlowNode } from '../model/flowTypes'
import { useFlowReadOnly } from '../model/flowReadOnly'

/** Container for a frame node: selection resize controls and reflow on resize end. */
export function ActivityFrameNodeContainer(props: NodeProps<FrameFlowNode>) {
  const id = props.id
  const stored = useActivityStore((state) => getFrameById(state, id))
  const resizeFrame = useActivityStore((state) => state.resizeFrame)
  const renameFrame = useActivityStore((state) => state.renameFrame)
  const readOnly = useFlowReadOnly()
  const interaction = useFlowInteraction()
  const { getViewport } = useReactFlow()
  const frame = stored ?? props.data
  const resizeStartRef = useRef<ResizeSnapResult['rect'] | null>(null)

  function getFrameSnap(params: {
    x: number
    y: number
    width: number
    height: number
  }): ResizeSnapResult | null {
    const start = resizeStartRef.current
    if (!start) return null
    const store = useActivityStore.getState()
    return snapResizeRect({
      start,
      proposed: params,
      targets: store.frames
        .filter((item) => item.id !== id)
        .map((item) => ({
          id: item.id,
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
        })),
      threshold: 6 / (getViewport().zoom || 1),
      minWidth: 380,
      minHeight: 220,
    })
  }

  return (
    <FrameNodeView
      title={frame.title}
      readOnly={readOnly}
      onRename={(title) => {
        if (!readOnly) renameFrame(id, title)
      }}
      resizer={
        readOnly ? undefined : (
          <NodeResizer
            minWidth={380}
            minHeight={220}
            isVisible={Boolean(props.selected)}
            color="#94a3b8"
            onResizeStart={() => {
              const current = useActivityStore
                .getState()
                .frames.find((item) => item.id === id)
              resizeStartRef.current = current
                ? {
                    x: current.x,
                    y: current.y,
                    width: current.width,
                    height: current.height,
                  }
                : null
              interaction?.beginGesture()
              interaction?.setResizeGuides([], [])
            }}
            onResize={(_event, params) => {
              const snapped = getFrameSnap(params)
              const rect = snapped?.rect ?? {
                x: params.x,
                y: params.y,
                width: params.width,
                height: params.height,
              }
              interaction?.setResizeGuides(
                snapped?.linesX ?? [],
                snapped?.linesY ?? [],
              )
              interaction?.previewFrameResize(id, rect)
            }}
            onResizeEnd={(_event, params) => {
              const snapped = getFrameSnap(params)
              resizeStartRef.current = null
              interaction?.setResizeGuides([], [])
              const rect = snapped?.rect ?? params
              const current = useActivityStore
                .getState()
                .frames.find((item) => item.id === id)
              if (!current) {
                interaction?.endGesture()
                return
              }
              resizeFrame(id, {
                x: Number.isFinite(rect.x) ? Math.round(rect.x) : current.x,
                y: Number.isFinite(rect.y) ? Math.round(rect.y) : current.y,
                width: Math.round(rect.width),
                height: Math.round(rect.height),
              })
              interaction?.endGesture()
            }}
          />
        )
      }
    />
  )
}
