import type { ReactNode } from 'react'

export interface FrameNodeViewProps {
  title: string
  resizer?: ReactNode
}

/** Presentational frame body with a draggable title strip. */
export function FrameNodeView({ title, resizer }: FrameNodeViewProps) {
  return (
    <div className="frame-node">
      {resizer}
      <div className="frame-handle">
        <span className="frame-title">{title}</span>
      </div>
    </div>
  )
}
