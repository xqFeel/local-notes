import clsx from 'clsx'
import { EDGE_STYLES, EDGE_TYPE_OPTIONS } from '../lib/edgeTheme'
import type { ActivityEdgeType } from '../store/activityStore'

export interface ActivityEdgePopoverProps {
  x: number
  y: number
  edgeType: ActivityEdgeType
  labelDraft: string
  onLabelChange: (value: string) => void
  onSaveLabel: () => void
  onSetType: (type: ActivityEdgeType) => void
}

/** Presentational edge popover: label input and edge type list. */
export function ActivityEdgePopover({
  x,
  y,
  edgeType,
  labelDraft,
  onLabelChange,
  onSaveLabel,
  onSetType,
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
      <div className="edge-type-list">
        {EDGE_TYPE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={clsx('edge-type-item', edgeType === option.value && 'active')}
            onClick={() => onSetType(option.value)}
          >
            <span
              className="edge-type-swatch"
              style={{ background: EDGE_STYLES[option.value].color }}
            />
            <span className="edge-type-label">{option.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
