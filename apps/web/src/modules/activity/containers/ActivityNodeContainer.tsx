import { NodeResizer, type NodeProps } from '@xyflow/react'
import { useEffect, useState } from 'react'
import { TermRefPopoverContainer, type TermRefAnchor } from '@/modules/glossary'
import { ActivityNodeView } from '../components/ActivityNodeView'
import { useFlowInteraction } from '../model/flowInteraction'
import { defaultActivityShape, getNodeById, useActivityStore } from '../store/activityStore'
import type { ActivityFlowNode } from '../model/flowTypes'
import { useFlowReadOnly } from '../model/flowReadOnly'

/** Container for one activity node: reads canonical node data and writes edits. */
export function ActivityNodeContainer(props: NodeProps<ActivityFlowNode>) {
  const id = props.id
  const stored = useActivityStore((state) => getNodeById(state, id))
  const renameNode = useActivityStore((state) => state.renameNode)
  const readOnly = useFlowReadOnly()
  const interaction = useFlowInteraction()
  const node = stored ?? props.data
  const [termOpen, setTermOpen] = useState(false)
  const [anchor, setAnchor] = useState<TermRefAnchor | undefined>(undefined)
  const shape = node.shape ?? defaultActivityShape(node.kind)
  const minWidth = shape === 'diamond' ? 120 : shape === 'circle' ? 90 : 100
  const minHeight = shape === 'diamond' ? 72 : shape === 'circle' ? 90 : 44

  useEffect(() => {
    if (!termOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element) {
        if (target.closest('.term-ref-popover')) return
        const toggle = target.closest('.term-ref-toggle')
        if (toggle?.getAttribute('data-term-node') === id) return
      }
      setTermOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTermOpen(false)
    }
    const closeOnViewportChange = () => setTermOpen(false)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('flow-viewport-change', closeOnViewportChange)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('flow-viewport-change', closeOnViewportChange)
    }
  }, [termOpen, id])

  return (
    <ActivityNodeView
      data={node}
      selected={props.selected}
      readOnly={readOnly}
      onRename={(label) => {
        if (!readOnly && !node.termRef) renameNode(id, label)
      }}
      onChangeTabContent={(tabId, content) => {
        if (!readOnly && !node.termRef) {
          useActivityStore.getState().setNodeTabContent(id, tabId, content)
        }
      }}
      onRemoveTab={(tabId) => {
        if (!readOnly && !node.termRef) {
          useActivityStore.getState().removeNodeTab(id, tabId)
        }
      }}
      resizer={
        readOnly || !props.selected ? undefined : (
          <NodeResizer
            minWidth={minWidth}
            minHeight={minHeight}
            keepAspectRatio={shape === 'circle' || shape === 'diamond'}
            isVisible={Boolean(props.selected)}
            color="#94a3b8"
            onResizeStart={() => interaction?.beginGesture()}
            onResizeEnd={(_event, params) => {
              const store = useActivityStore.getState()
              const current = store.nodes.find((item) => item.id === id)
              if (!current) {
                interaction?.endGesture()
                return
              }
              const frame = current.parentId
                ? store.frames.find((item) => item.id === current.parentId)
                : undefined
              let width = Math.max(minWidth, Math.round(params.width))
              let height = Math.max(minHeight, Math.round(params.height))
              let x = Math.round(params.x)
              let y = Math.round(params.y)
              if (frame) {
                width = Math.min(width, frame.width)
                height = Math.min(height, frame.height)
                x = Math.max(0, Math.min(x, frame.width - width))
                y = Math.max(0, Math.min(y, frame.height - height))
              }
              store.resizeNode(id, { x, y, width, height })
              interaction?.endGesture()
            }}
          />
        )
      }
      termOpen={termOpen}
      onToggleTerm={(button) => {
        const rect = button.getBoundingClientRect()
        setAnchor({ left: rect.left, top: rect.top, bottom: rect.bottom })
        setTermOpen((value) => !value)
      }}
      termPopover={
        termOpen && node.termRef ? (
          <TermRefPopoverContainer termRef={node.termRef} anchor={anchor} />
        ) : null
      }
    />
  )
}
