import clsx from 'clsx'
import { NODE_THEMES } from '../lib/nodeTheme'
import { ACTIVITY_SHAPES, type ActivityShape } from '../store/activityStore'

export interface ActivityNodePopoverProps {
  x: number
  y: number
  theme?: string
  shape?: ActivityShape
  canManageTabs?: boolean
  onSetTheme: (theme?: string) => void
  onSetShape?: (shape: ActivityShape) => void
  onAddTab?: () => void
  onRemoveKeepingConnections?: () => void
}

/** Presentational node popover: choose a node theme color, shape and manage note tabs. */
export function ActivityNodePopover({
  x,
  y,
  theme,
  shape,
  canManageTabs = false,
  onSetTheme,
  onSetShape,
  onAddTab,
  onRemoveKeepingConnections,
}: ActivityNodePopoverProps) {
  return (
    <div
      className="node-popover"
      style={{ left: `${x}px`, top: `${y}px` }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="node-popover-head">主题颜色</div>
      <div className="node-theme-grid">
        {NODE_THEMES.map((option) => (
          <button
            key={option.id}
            type="button"
            className={clsx('node-theme-option', theme === option.id && 'active')}
            aria-pressed={theme === option.id}
            title={option.label}
            onClick={() => onSetTheme(option.id)}
          >
            <span className="node-theme-dot" style={{ background: option.color }} />
            <span>{option.label}</span>
          </button>
        ))}
        <button
          type="button"
          className={clsx('node-theme-option', !theme && 'active')}
          aria-pressed={!theme}
          title="默认"
          onClick={() => onSetTheme(undefined)}
        >
          <span className="node-theme-dot is-default" />
          <span>默认</span>
        </button>
      </div>
      {onSetShape ? (
        <>
          <div className="node-popover-divider" />
          <div className="node-popover-head">节点形状</div>
          <div className="node-shape-grid">
            {ACTIVITY_SHAPES.map((option) => (
              <button
                key={option.value}
                type="button"
                className={clsx(
                  'node-shape-option',
                  shape === option.value && 'active',
                )}
                aria-pressed={shape === option.value}
                onClick={() => onSetShape(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </>
      ) : null}
      {canManageTabs && onAddTab ? (
        <>
          <div className="node-popover-divider" />
          <div className="node-popover-head">说明页签</div>
          <button type="button" className="node-add-tab" onClick={onAddTab}>
            添加说明页
          </button>
        </>
      ) : null}
      {onRemoveKeepingConnections ? (
        <>
          <div className="node-popover-divider" />
          <button
            type="button"
            className="node-popover-danger"
            onClick={onRemoveKeepingConnections}
          >
            删除并连接上下游
          </button>
        </>
      ) : null}
    </div>
  )
}
