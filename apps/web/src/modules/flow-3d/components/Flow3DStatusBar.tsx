import { useFlow3DStore } from '../store/flow3dStore'

/** Bottom hint bar showing the active single-object mode, focus lock and placement hint. */
export function Flow3DStatusBar() {
  const selected = useFlow3DStore((state) => state.selected)
  const nodes = useFlow3DStore((state) => state.nodes)
  const frames = useFlow3DStore((state) => state.frames)
  const moveEnabled = useFlow3DStore((state) => state.moveEnabled)
  const scaleEnabled = useFlow3DStore((state) => state.scaleEnabled)
  const resizeEnabled = useFlow3DStore((state) => state.resizeEnabled)
  const focusTarget = useFlow3DStore((state) => state.focusTarget)
  const placementHint = useFlow3DStore((state) => state.placementHint)
  const setMoveEnabled = useFlow3DStore((state) => state.setMoveEnabled)
  const setScaleEnabled = useFlow3DStore((state) => state.setScaleEnabled)
  const setResizeEnabled = useFlow3DStore((state) => state.setResizeEnabled)
  const clearCameraFocus = useFlow3DStore((state) => state.clearCameraFocus)

  const selectedNode =
    selected?.kind === 'node'
      ? nodes.find((node) => node.id === selected.id) ?? null
      : null
  const selectedFrame =
    selected?.kind === 'frame'
      ? frames.find((frame) => frame.id === selected.id) ?? null
      : null
  const selectedLabel = selectedNode
    ? selectedNode.label || selectedNode.id
    : selectedFrame
      ? selectedFrame.title || selectedFrame.id
      : ''

  let mode: {
    label: string
    hint: string
    clear: () => void
  } | null = null
  if (moveEnabled && (selectedNode || selectedFrame)) {
    mode = {
      label: '移动',
      hint: '拖动轴向箭头移动 · Esc 退出',
      clear: () => setMoveEnabled(false),
    }
  } else if (scaleEnabled && selectedNode) {
    mode = {
      label: '缩放',
      hint: '拖动轴向方块缩放 · Esc 退出',
      clear: () => setScaleEnabled(false),
    }
  } else if (resizeEnabled && (selectedNode || selectedFrame)) {
    mode = {
      label: '尺寸调整',
      hint: '拖动角点/面调整 · Esc 退出',
      clear: () => setResizeEnabled(false),
    }
  }

  const focusNode =
    focusTarget?.kind === 'node'
      ? nodes.find((node) => node.id === focusTarget.id) ?? null
      : null
  const focusFrame =
    focusTarget?.kind === 'frame'
      ? frames.find((frame) => frame.id === focusTarget.id) ?? null
      : null
  const focusLabel = focusNode
    ? focusNode.label || focusNode.id
    : focusFrame
      ? focusFrame.title || focusFrame.id
      : ''

  if (!placementHint && !mode && !focusTarget) return null

  return (
    <div className="flow3d-status-bar" role="status" aria-live="polite">
      {placementHint ? (
        <div className="flow3d-status-chip">
          <span>{placementHint}</span>
        </div>
      ) : null}
      {mode ? (
        <div className="flow3d-status-chip active">
          <strong>
            {mode.label} · {selectedLabel}
          </strong>
          <span>{mode.hint}</span>
          <button
            type="button"
            className="flow3d-status-close"
            aria-label={`退出${mode.label}模式`}
            title={`退出${mode.label}模式`}
            onClick={mode.clear}
          >
            ×
          </button>
        </div>
      ) : null}
      {focusTarget ? (
        <div className="flow3d-status-chip active">
          <strong>聚焦中 · {focusLabel || focusTarget.id}</strong>
          <span>相机持续跟随 · Esc 退出</span>
          <button
            type="button"
            className="flow3d-status-close"
            aria-label="取消相机聚焦"
            title="取消相机聚焦"
            onClick={clearCameraFocus}
          >
            ×
          </button>
        </div>
      ) : null}
    </div>
  )
}
