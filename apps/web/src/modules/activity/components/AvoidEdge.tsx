import {
  BaseEdge,
  useStore,
  useStoreApi,
  type Edge,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react'
import { useMemo } from 'react'
import { sourceHandleOf, targetHandleOf } from '../lib/edgeAnchors'
import { computeAvoidRoute, type RoutingBox } from '../lib/flowRouting'
import { activityNodeSize, type ActivityNode } from '../store/activityStore'
import type { ActivityEdgeData } from '../model/flowTypes'

type AvoidEdgeType = Edge<ActivityEdgeData, 'avoid'>

function boxFromNode(node: InternalNode): RoutingBox | null {
  const data = node.data as Partial<ActivityNode> | undefined
  if (!data || data.kind === undefined) return null
  const fallback = activityNodeSize(data as ActivityNode)
  const width = node.measured?.width ?? node.width ?? fallback.width
  const height = node.measured?.height ?? node.height ?? fallback.height
  return {
    id: node.id,
    x: node.internals.positionAbsolute.x,
    y: node.internals.positionAbsolute.y,
    width: width > 0 ? width : fallback.width,
    height: height > 0 ? height : fallback.height,
  }
}

/** Orthogonal edge that routes around other activity nodes via A*. */
export function AvoidEdge({
  id,
  source,
  target,
  sourceHandleId,
  targetHandleId,
  sourceX,
  sourceY,
  targetX,
  targetY,
  label,
  labelStyle,
  labelShowBg,
  labelBgStyle,
  labelBgPadding,
  labelBgBorderRadius,
  style,
  markerStart,
  markerEnd,
  interactionWidth,
}: EdgeProps<AvoidEdgeType>) {
  const store = useStoreApi()
  // nodeLookup can be mutated in place while dragging; subscribe to a
  // geometry signature so the route recomputes when any node moves or resizes.
  const geometryKey = useStore((state) => {
    const parts: string[] = []
    for (const node of state.nodeLookup.values()) {
      if (node.type !== 'activity') continue
      const x = node.internals.positionAbsolute.x
      const y = node.internals.positionAbsolute.y
      const width = node.measured?.width ?? node.width ?? 0
      const height = node.measured?.height ?? node.height ?? 0
      parts.push(`${node.id}:${x},${y},${width},${height}`)
    }
    parts.sort()
    return parts.join('|')
  })
  const nodeLookup = store.getState().nodeLookup

  const route = useMemo(() => {
    void geometryKey
    const sourceNode = nodeLookup.get(source)
    const targetNode = nodeLookup.get(target)
    if (!sourceNode || !targetNode) return null
    const sourceBox = boxFromNode(sourceNode)
    const targetBox = boxFromNode(targetNode)
    if (!sourceBox || !targetBox) return null
    const obstacles: RoutingBox[] = []
    for (const node of nodeLookup.values()) {
      if (node.type !== 'activity') continue
      if (node.id === source || node.id === target) continue
      const box = boxFromNode(node)
      if (box) obstacles.push(box)
    }
    return computeAvoidRoute({
      sourceBox,
      targetBox,
      sourceHandle: sourceHandleOf(sourceHandleId ?? undefined),
      targetHandle: targetHandleOf(targetHandleId ?? undefined),
      obstacles,
      sourceId: source,
      targetId: target,
    })
  }, [nodeLookup, geometryKey, source, target, sourceHandleId, targetHandleId])

  const fallbackPath = `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`
  return (
    <BaseEdge
      id={id}
      path={route?.path ?? fallbackPath}
      labelX={route ? route.labelX : (sourceX + targetX) / 2}
      labelY={route ? route.labelY : (sourceY + targetY) / 2}
      label={label}
      labelStyle={labelStyle}
      labelShowBg={labelShowBg}
      labelBgStyle={labelBgStyle}
      labelBgPadding={labelBgPadding}
      labelBgBorderRadius={labelBgBorderRadius}
      markerStart={markerStart}
      markerEnd={markerEnd}
      style={style}
      interactionWidth={interactionWidth}
    />
  )
}
