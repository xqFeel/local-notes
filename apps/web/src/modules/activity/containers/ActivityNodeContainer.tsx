import type { NodeProps } from '@xyflow/react'
import { useEffect, useState } from 'react'
import { TermRefPopoverContainer, type TermRefAnchor } from '@/modules/glossary'
import { ActivityNodeView } from '../components/ActivityNodeView'
import { useActivityStore } from '../store/activityStore'
import type { ActivityFlowNode } from '../model/flowTypes'
import { useFlowReadOnly } from '../model/flowReadOnly'

/** Container for one activity node: reads canonical node data and writes renames. */
export function ActivityNodeContainer(props: NodeProps<ActivityFlowNode>) {
  const id = props.id
  const stored = useActivityStore((state) => state.nodes.find((node) => node.id === id))
  const renameNode = useActivityStore((state) => state.renameNode)
  const readOnly = useFlowReadOnly()
  const node = stored ?? props.data
  const [termOpen, setTermOpen] = useState(false)
  const [anchor, setAnchor] = useState<TermRefAnchor | undefined>(undefined)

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
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [termOpen, id])

  return (
    <ActivityNodeView
      data={node}
      selected={props.selected}
      readOnly={readOnly}
      onRename={(label) => {
        if (!readOnly) renameNode(id, label)
      }}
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
