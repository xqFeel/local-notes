import { Tooltip } from '@local-notes/ui'
import clsx from 'clsx'
import { FLOW3D_PRIMITIVES, type Flow3DPrimitive } from '../model/types'

export interface Flow3DDockProps {
  readOnly: boolean
  moveEnabled: boolean
  scaleEnabled: boolean
  onStartPlacement: (primitive: Flow3DPrimitive | 'frame') => void
  onToggleMove: () => void
  onToggleScale: () => void
  onFitAll: () => void
  onResetView: () => void
}

const PRIMITIVE_ICONS: Record<Flow3DPrimitive | 'frame', JSX.Element> = {
  box: (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M4 6.5 10 3l6 3.5v7L10 17l-6-3.5z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M4 6.5 10 10l6-3.5M10 10v7" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  ),
  roundedBox: (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="12" height="12" rx="3.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="m7.2 7.4 2.8 1.7 2.8-1.7M10 9.1V14" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" opacity="0.75" />
    </svg>
  ),
  sphere: (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="6" stroke="currentColor" strokeWidth="1.4" />
      <ellipse cx="10" cy="10" rx="6" ry="2.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M10 4v12" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  ),
  cylinder: (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <ellipse cx="10" cy="5.5" rx="5" ry="2.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5 5.5v9c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2v-9" stroke="currentColor" strokeWidth="1.4" />
      <path d="M5 5.5c0 1.2 2.2 2.2 5 2.2s5-1 5-2.2" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  ),
  octahedron: (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M10 2.5 16.5 10 10 17.5 3.5 10z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M3.5 10h13M10 2.5v15" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  ),
  frame: (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="3.5" y="4.5" width="13" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2.5 2" />
      <path d="M6.5 4.5v11M13.5 4.5v11M3.5 8h13M3.5 12h13" stroke="currentColor" strokeWidth="1" opacity="0.6" />
    </svg>
  ),
}

/** Left tool dock for 3D Flow models and view helpers. */
export function Flow3DDock({
  readOnly,
  moveEnabled,
  scaleEnabled,
  onStartPlacement,
  onToggleMove,
  onToggleScale,
  onFitAll,
  onResetView,
}: Flow3DDockProps) {
  if (readOnly) return null
  return (
    <aside className="flow3d-dock" aria-label="3D 模型工具栏">
      <div className="flow3d-dock-group">
        {FLOW3D_PRIMITIVES.map((item) => (
          <Tooltip key={item.value} content={item.label}>
            <button
              type="button"
              className="flow3d-tool"
              aria-label={item.label}
              onPointerDown={(event) => {
                event.preventDefault()
                onStartPlacement(item.value)
              }}
            >
              {PRIMITIVE_ICONS[item.value]}
            </button>
          </Tooltip>
        ))}
        <Tooltip content="Frame">
          <button
            type="button"
            className="flow3d-tool"
            aria-label="Frame"
            onPointerDown={(event) => {
              event.preventDefault()
              onStartPlacement('frame')
            }}
          >
            {PRIMITIVE_ICONS.frame}
          </button>
        </Tooltip>
      </div>
      <div className="flow3d-dock-divider" />
      <div className="flow3d-dock-group">
        <Tooltip content={moveEnabled ? '关闭移动' : '开启移动（可拖动所有模型）'}>
          <button
            type="button"
            className={clsx('flow3d-tool flow3d-tool-text', moveEnabled && 'active')}
            aria-pressed={moveEnabled}
            onClick={onToggleMove}
          >
            移动
          </button>
        </Tooltip>
        <Tooltip content={scaleEnabled ? '关闭缩放' : '开启缩放（可缩放所有模型）'}>
          <button
            type="button"
            className={clsx('flow3d-tool flow3d-tool-text', scaleEnabled && 'active')}
            aria-pressed={scaleEnabled}
            onClick={onToggleScale}
          >
            缩放
          </button>
        </Tooltip>
      </div>
      <div className="flow3d-dock-divider" />
      <div className="flow3d-dock-group">
        <button type="button" className="flow3d-tool flow3d-tool-text" onClick={onFitAll}>
          适应
        </button>
        <button type="button" className="flow3d-tool flow3d-tool-text" onClick={onResetView}>
          重置
        </button>
      </div>
    </aside>
  )
}
