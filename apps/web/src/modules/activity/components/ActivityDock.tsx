import type { DragEvent } from 'react'
import { ACTIVITY_SHAPES, type ActivityShape } from '../store/activityStore'

export interface ActivityDockProps {
  onShapeDragStart: (event: DragEvent<HTMLButtonElement>, shape: ActivityShape) => void
  onFrameDragStart: (event: DragEvent<HTMLButtonElement>) => void
}

function ShapeIcon({ shape }: { shape: ActivityShape }) {
  if (shape === 'circle') {
    return (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="5" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    )
  }
  if (shape === 'diamond') {
    return (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M8 2.3 13.7 8 8 13.7 2.3 8Z"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  if (shape === 'rounded') {
    return (
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect
          x="3"
          y="4"
          width="10"
          height="8"
          rx="3.2"
          stroke="currentColor"
          strokeWidth="1.3"
        />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="10" height="8" rx="0.8" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  )
}

/** Presentational bottom dock: draggable shapes and Frame tool. */
export function ActivityDock({ onShapeDragStart, onFrameDragStart }: ActivityDockProps) {
  return (
    <div className="activity-dock" role="toolbar" aria-label="实现图工具栏">
      <div className="shape-row">
        {ACTIVITY_SHAPES.map((shape) => (
          <button
            key={shape.value}
            type="button"
            className="dock-shape"
            draggable
            title={`拖拽${shape.label}到画布`}
            aria-label={`拖拽${shape.label}到画布`}
            onDragStart={(event) => onShapeDragStart(event, shape.value)}
          >
            <ShapeIcon shape={shape.value} />
          </button>
        ))}
      </div>

      <span className="dock-divider" />

      <button
        type="button"
        className="dock-button"
        draggable
        title="拖拽 Frame 到画布"
        onDragStart={onFrameDragStart}
      >
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 5.2V3h2.2M10.8 3H13v2.2M13 10.8V13h-2.2M5.2 13H3v-2.2"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span>Frame</span>
      </button>
    </div>
  )
}
