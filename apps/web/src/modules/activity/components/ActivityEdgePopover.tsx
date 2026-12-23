import clsx from 'clsx'
import { EDGE_ROUTE_OPTIONS, EDGE_STYLES, EDGE_TYPE_OPTIONS } from '../lib/edgeTheme'
import type { ActivityEdgeRoute, ActivityEdgeType } from '../store/activityStore'

export interface ActivityEdgePopoverProps {
  x: number
  y: number
  edgeType: ActivityEdgeType
  edgeRoute: ActivityEdgeRoute
  labelDraft: string
  onLabelChange: (value: string) => void
  onSaveLabel: () => void
  onSetType: (type: ActivityEdgeType) => void
  onSetRoute: (route: ActivityEdgeRoute) => void
  autoFocusLabel?: boolean
  onInsertNode?: () => void
}

/** Presentational edge popover: label, edge type and route. */
export function ActivityEdgePopover({
  x,
  y,
  edgeType,
  edgeRoute,
  labelDraft,
  onLabelChange,
  onSaveLabel,
  onSetType,
  onSetRoute,
  autoFocusLabel = false,
  onInsertNode,
}: ActivityEdgePopoverProps) {
  return (
    <div
      className="edge-popover"
      style={{ left: `${x}px`, top: `${y}px` }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="edge-popover-head">连线</div>
      <div className="edge-label-row">
        <input
          className="edge-label-input"
          value={labelDraft}
          placeholder="添加文字"
          autoFocus={autoFocusLabel}
          onFocus={(event) => {
            if (autoFocusLabel) event.currentTarget.select()
          }}
          onChange={(event) => onLabelChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              onSaveLabel()
            }
          }}
        />
        <button type="button" className="edge-label-save" onClick={onSaveLabel}>
          保存
        </button>
      </div>
      <div className="edge-popover-subhead">线条风格</div>
      <div className="edge-type-list">
        {EDGE_TYPE_OPTIONS.map((option) => {
          const style = EDGE_STYLES[option.value]
          return (
            <button
              key={option.value}
              type="button"
              className={clsx('edge-type-item', edgeType === option.value && 'active')}
              aria-pressed={edgeType === option.value}
              onClick={() => onSetType(option.value)}
            >
              <span className="edge-style-sample" aria-hidden="true">
                <svg viewBox="0 0 44 12" fill="none">
                  <path
                    d="M1 6h38"
                    stroke={style.color}
                    strokeWidth="1.7"
                    strokeDasharray={style.dash}
                    strokeLinecap="round"
                  />
                  <path
                    d="m35 2 4 4-4 4"
                    stroke={style.color}
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span className="edge-type-label">{option.label}</span>
            </button>
          )
        })}
      </div>

      {onInsertNode ? (
        <button type="button" className="edge-insert-button" onClick={onInsertNode}>
          在连线中间插入节点
        </button>
      ) : null}
      <div className="edge-popover-subhead">走向类型</div>
      <div className="edge-route-list">
        {EDGE_ROUTE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={clsx('edge-route-item', edgeRoute === option.value && 'active')}
            aria-pressed={edgeRoute === option.value}
            onClick={() => onSetRoute(option.value)}
          >
            <svg viewBox="0 0 44 16" fill="none" aria-hidden="true">
              <path
                d={option.preview}
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
