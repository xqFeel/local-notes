import { NodeResizer, useReactFlow, type NodeProps } from '@xyflow/react'
import { useEffect, useRef, useState } from 'react'
import { TermRefPopoverContainer, type TermRefAnchor } from '@/modules/glossary'
import { ActivityNodeView } from '../components/ActivityNodeView'
import { snapResizeRect } from '../lib/flowResizeSnap'
import { useFlowInteraction } from '../model/flowInteraction'
import {
  activityNodeSize,
  defaultActivityShape,
  getFrameMap,
  getNodeById,
  useActivityStore,
  type ActivityFrame,
} from '../store/activityStore'
import type { ActivityFlowNode } from '../model/flowTypes'
import { useFlowReadOnly } from '../model/flowReadOnly'

/** Container for one activity node: reads canonical node data and writes edits. */
export function ActivityNodeContainer(props: NodeProps<ActivityFlowNode>) {
  const id = props.id
  const stored = useActivityStore((state) => getNodeById(state, id))
  const renameNode = useActivityStore((state) => state.renameNode)
  const readOnly = useFlowReadOnly()
  const interaction = useFlowInteraction()
  const { getViewport } = useReactFlow()
  const node = stored ?? props.data
  const [termOpen, setTermOpen] = useState(false)
  const [anchor, setAnchor] = useState<TermRefAnchor | undefined>(undefined)
  const resizeStartRef = useRef<{
    frame?: ActivityFrame
    rect: { x: number; y: number; width: number; height: number }
  } | null>(null)
  const shape = node.shape ?? defaultActivityShape(node.kind)
  const minWidth = shape === 'diamond' ? 120 : shape === 'circle' ? 90 : 100
  const minHeight = shape === 'diamond' ? 72 : shape === 'circle' ? 90 : 44

  function getResizeSnap(params: { x: number; y: number; width: number; height: number }) {
    const started = resizeStartRef.current
    if (!started) return null
    if (shape === 'circle' || shape === 'diamond') return null
    const store = useActivityStore.getState()
    const frame = started.frame
    const frameMap = getFrameMap(store)
    const targets = store.nodes
      .filter((item) => item.id !== id)
      .map((item) => {
        const parent = item.parentId ? frameMap.get(item.parentId) : undefined
        const size = activityNodeSize(item)
        return {
          id: item.id,
          x: (parent?.x ?? 0) + item.x,
          y: (parent?.y ?? 0) + item.y,
          width: size.width,
          height: size.height,
        }
      })
    const proposed = {
      x: (frame?.x ?? 0) + params.x,
      y: (frame?.y ?? 0) + params.y,
      width: params.width,
      height: params.height,
    }
    const zoom = getViewport().zoom || 1
    const snap = snapResizeRect({
      start: started.rect,
      proposed,
      targets,
      threshold: 6 / zoom,
      minWidth,
      minHeight,
    })
    return {
      relative: {
        x: snap.rect.x - (frame?.x ?? 0),
        y: snap.rect.y - (frame?.y ?? 0),
        width: snap.rect.width,
        height: snap.rect.height,
      },
      linesX: snap.linesX,
      linesY: snap.linesY,
    }
  }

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
            onResizeStart={() => {
              const store = useActivityStore.getState()
              const current = store.nodes.find((item) => item.id === id)
              const frame = current?.parentId
                ? store.frames.find((item) => item.id === current.parentId)
                : undefined
              const size = current ? activityNodeSize(current) : undefined
              resizeStartRef.current =
                current && size
                  ? {
                      frame,
                      rect: {
                        x: (frame?.x ?? 0) + current.x,
                        y: (frame?.y ?? 0) + current.y,
                        width: size.width,
                        height: size.height,
                      },
                    }
                  : null
              interaction?.beginGesture()
              interaction?.setResizeGuides([], [])
            }}
            onResize={(_event, params) => {
              const snapped = getResizeSnap(params)
              interaction?.setResizeGuides(
                snapped?.linesX ?? [],
                snapped?.linesY ?? [],
              )
            }}
            onResizeEnd={(_event, params) => {
              const snapped = getResizeSnap(params)
              resizeStartRef.current = null
              interaction?.setResizeGuides([], [])
              const resizeParams = snapped?.relative ?? params
              const store = useActivityStore.getState()
              const current = store.nodes.find((item) => item.id === id)
              if (!current) {
                interaction?.endGesture()
                return
              }
              const frame = current.parentId
                ? store.frames.find((item) => item.id === current.parentId)
                : undefined
              let width = Math.max(minWidth, Math.round(resizeParams.width))
              let height = Math.max(minHeight, Math.round(resizeParams.height))
              let x = Math.round(resizeParams.x)
              let y = Math.round(resizeParams.y)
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
