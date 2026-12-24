import type { Node } from '@xyflow/react'
import type { ActivityFrame, ActivityNode } from '../store/activityStore'

export type ActivityNodeData = ActivityNode & Record<string, unknown>
export type FrameNodeData = ActivityFrame & Record<string, unknown>

export type ActivityFlowNode = Node<ActivityNodeData, 'activity'>
export type FrameFlowNode = Node<FrameNodeData, 'frame'>
export type ActivityGraphNode = ActivityFlowNode | FrameFlowNode

export type ActivityEdgeData = {
  edgeType: import('../store/activityStore').ActivityEdgeType
  route: import('../store/activityStore').ActivityEdgeRoute
  labelT?: number
}
