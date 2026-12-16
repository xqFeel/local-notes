import type { ReactNode, RefObject } from 'react'

export interface GraphStageProps {
  containerRef: RefObject<HTMLDivElement>
  cardSlot: ReactNode
  error: string
  loading: boolean
  nodeCount: number
}

/** Presentational graph canvas with status overlays. */
export function GraphStage({
  containerRef,
  cardSlot,
  error,
  loading,
  nodeCount,
}: GraphStageProps) {
  return (
    <div className="graph-stage">
      <div ref={containerRef} className="graph-canvas" />
      {cardSlot}
      {error ? (
        <p className="graph-overlay graph-error">{error}</p>
      ) : loading && nodeCount === 0 ? (
        <p className="graph-overlay">加载中…</p>
      ) : nodeCount === 0 ? (
        <p className="graph-overlay">暂无关系数据</p>
      ) : null}
    </div>
  )
}
