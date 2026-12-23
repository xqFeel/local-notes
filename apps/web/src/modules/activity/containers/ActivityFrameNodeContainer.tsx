import { NodeResizer, type NodeProps } from '@xyflow/react'
import { FrameNodeView } from '../components/FrameNodeView'
import { useFlowInteraction } from '../model/flowInteraction'
import { useActivityStore } from '../store/activityStore'
import type { FrameFlowNode } from '../model/flowTypes'
import { useFlowReadOnly } from '../model/flowReadOnly'

/** Container for a frame node: selection resize controls and reflow on resize end. */
export function ActivityFrameNodeContainer(props: NodeProps<FrameFlowNode>) {
  const id = props.id
  const stored = useActivityStore((state) => state.frames.find((frame) => frame.id === id))
  const resizeFrame = useActivityStore((state) => state.resizeFrame)
  const renameFrame = useActivityStore((state) => state.renameFrame)
  const readOnly = useFlowReadOnly()
  const interaction = useFlowInteraction()
  const frame = stored ?? props.data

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
            onResizeStart={() => interaction?.beginGesture()}
            onResize={(_event, params) => {
              interaction?.previewFrameResize(id, {
                x: params.x,
                y: params.y,
                width: params.width,
                height: params.height,
              })
            }}
            onResizeEnd={(_event, params) => {
              const current = useActivityStore
                .getState()
                .frames.find((item) => item.id === id)
              if (!current) {
                interaction?.endGesture()
                return
              }
              resizeFrame(id, {
                x: Number.isFinite(params.x) ? Math.round(params.x) : current.x,
                y: Number.isFinite(params.y) ? Math.round(params.y) : current.y,
                width: Math.round(params.width),
                height: Math.round(params.height),
              })
              interaction?.endGesture()
            }}
          />
        )
      }
    />
  )
}
