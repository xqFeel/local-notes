import type { NodeProps } from '@xyflow/react'
import { ActivityNodeView } from '../components/ActivityNodeView'
import { useActivityStore } from '../store/activityStore'
import type { ActivityFlowNode } from '../model/flowTypes'

/** Container for one activity node: reads canonical node data and writes renames. */
export function ActivityNodeContainer(props: NodeProps<ActivityFlowNode>) {
  const id = props.id
  const stored = useActivityStore((state) => state.nodes.find((node) => node.id === id))
  const renameNode = useActivityStore((state) => state.renameNode)
  const node = stored ?? props.data

  return (
    <ActivityNodeView
      data={node}
      selected={props.selected}
      onRename={(label) => renameNode(id, label)}
    />
  )
}
