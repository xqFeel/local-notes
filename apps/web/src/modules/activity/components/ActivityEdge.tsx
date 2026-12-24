import {
  BaseEdge,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react'
import { useMemo } from 'react'
import { FlowEdgeLabel } from './FlowEdgeLabel'
import type { ActivityEdgeData } from '../model/flowTypes'

type FlowEdgeType = Edge<ActivityEdgeData, 'activity'>

/** Standard edge routes (rounded/orthogonal/bezier/straight) with a draggable HTML label. */
export function FlowEdge({
  id,
  data,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  label,
  style,
  markerStart,
  markerEnd,
  interactionWidth,
}: EdgeProps<FlowEdgeType>) {
  const route = data?.route ?? 'rounded'
  const [path, labelX, labelY] = useMemo(() => {
    if (route === 'straight') {
      return getStraightPath({ sourceX, sourceY, targetX, targetY })
    }
    if (route === 'bezier') {
      return getBezierPath({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
      })
    }
    return getSmoothStepPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      borderRadius: route === 'rounded' ? 8 : 0,
      offset: 20,
    })
  }, [
    route,
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  ])

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={style}
        markerStart={markerStart}
        markerEnd={markerEnd}
        interactionWidth={interactionWidth}
      />
      {label ? (
        <FlowEdgeLabel
          edgeId={id}
          path={path}
          label={label}
          fallbackX={labelX}
          fallbackY={labelY}
          labelT={data?.labelT}
        />
      ) : null}
    </>
  )
}
