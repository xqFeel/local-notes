import { useReactFlow, useStore } from '@xyflow/react'

export interface FlowZoomBarProps {
  onFitAll: () => void
  onFitSelection?: () => void
  hasSelection?: boolean
  minimapOpen?: boolean
  onToggleMinimap?: () => void
}

/** Bottom-right canvas zoom controls: fit, minimap, zoom out, reset and zoom in. */
export function FlowZoomBar({
  onFitAll,
  onFitSelection,
  hasSelection = false,
  minimapOpen = false,
  onToggleMinimap,
}: FlowZoomBarProps) {
  const { zoomIn, zoomOut, zoomTo } = useReactFlow()
  const zoom = useStore((state) => state.transform[2])
  const percent = Math.round(zoom * 100)

  return (
    <div className="flow-zoom-bar" role="group" aria-label="画布缩放">
      <button type="button" className="flow-zoom-button" title="适应画布" onClick={onFitAll}>
        适应
      </button>
      {hasSelection && onFitSelection ? (
        <button
          type="button"
          className="flow-zoom-button"
          title="缩放到选中"
          onClick={onFitSelection}
        >
          选中
        </button>
      ) : null}
      <button
        type="button"
        className="flow-zoom-button"
        aria-label="缩小"
        title="缩小"
        onClick={() => void zoomOut({ duration: 150 })}
      >
        −
      </button>
      <button
        type="button"
        className="flow-zoom-percent"
        title="重置为 100%"
        onClick={() => void zoomTo(1, { duration: 150 })}
      >
        {percent}%
      </button>
      {onToggleMinimap ? (
        <button
          type="button"
          className={`flow-zoom-button${minimapOpen ? ' is-active' : ''}`}
          title={minimapOpen ? '隐藏小地图' : '显示小地图'}
          aria-pressed={minimapOpen}
          onClick={onToggleMinimap}
        >
          地图
        </button>
      ) : null}
      <button
        type="button"
        className="flow-zoom-button"
        aria-label="放大"
        title="放大"
        onClick={() => void zoomIn({ duration: 150 })}
      >
        +
      </button>
    </div>
  )
}
