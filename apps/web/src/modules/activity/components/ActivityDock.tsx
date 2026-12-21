import { Tooltip } from '@local-notes/ui'
import clsx from 'clsx'
import type { DragEvent } from 'react'
import { ACTIVITY_SHAPES, type ActivityShape } from '../store/activityStore'

export interface ActivityDockProps {
  selectionMode: boolean
  frameDrawMode: boolean
  onToggleSelection: () => void
  onToggleFrameDraw: () => void
  onShapeDragStart: (event: DragEvent<HTMLButtonElement>, shape: ActivityShape) => void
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

/** Presentational bottom dock: draggable shapes and marquee selection tool. */
export function ActivityDock({
  selectionMode,
  frameDrawMode,
  onToggleSelection,
  onToggleFrameDraw,
  onShapeDragStart,
}: ActivityDockProps) {
  return (
    <div className="activity-dock" role="toolbar" aria-label="实现图工具栏">
      <div className="shape-row">
        {ACTIVITY_SHAPES.map((shape) => (
          <Tooltip key={shape.value} content={`拖拽${shape.label}到画布`}>
            <button
              type="button"
              className="dock-shape"
              draggable
              aria-label={`拖拽${shape.label}到画布`}
              onDragStart={(event) => onShapeDragStart(event, shape.value)}
            >
              <ShapeIcon shape={shape.value} />
            </button>
          </Tooltip>
        ))}
      </div>

      <span className="dock-divider" />

      <Tooltip content={frameDrawMode ? '退出 Frame 绘制' : '点击后框选创建 Frame'}>
        <button
          type="button"
          className={clsx('dock-button', frameDrawMode && 'active')}
          aria-pressed={frameDrawMode}
          onClick={onToggleFrameDraw}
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
      </Tooltip>

      <Tooltip content={selectionMode ? '退出框选工具' : '框选工具'}>
        <button
          type="button"
          className={clsx('dock-button', selectionMode && 'active')}
          aria-pressed={selectionMode}
          onClick={onToggleSelection}
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect
              x="2.6"
              y="3.2"
              width="10.8"
              height="9.6"
              rx="1.4"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeDasharray="2.2 2"
            />
          </svg>
          <span>框选</span>
        </button>
      </Tooltip>
    </div>
  )
}
