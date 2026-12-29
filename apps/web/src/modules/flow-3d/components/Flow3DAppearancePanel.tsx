import { CloseIcon } from '@local-notes/ui'
import { useEffect, useRef } from 'react'
import { MIN_NODE_OPACITY } from '../model/types'
import { useFlow3DStore } from '../store/flow3dStore'

/** Top-bar appearance popover: global opacity for all 3D models. */
export function Flow3DAppearancePanel() {
  const open = useFlow3DStore((state) => state.appearanceOpen)
  const nodeOpacity = useFlow3DStore((state) => state.nodeOpacity)
  const readOnly = useFlow3DStore((state) => state.readOnly)
  const setNodeOpacity = useFlow3DStore((state) => state.setNodeOpacity)
  const closeAppearance = useFlow3DStore((state) => state.closeAppearance)
  const panelRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: PointerEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return
      const element = event.target instanceof Element ? event.target : null
      if (element?.closest('[data-flow3d-appearance-trigger]')) return
      useFlow3DStore.getState().closeAppearance()
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') useFlow3DStore.getState().closeAppearance()
    }
    window.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [open])

  if (!open) return null

  const transparency = Math.round((1 - nodeOpacity) * 100)
  const maxTransparency = Math.round((1 - MIN_NODE_OPACITY) * 100)
  const clampedTransparency = Math.min(
    maxTransparency,
    Math.max(0, transparency),
  )

  return (
    <aside
      ref={panelRef}
      className="flow3d-appearance-panel"
      aria-label="外观设置"
    >
      <div className="flow3d-appearance-head">
        <strong>外观</strong>
        <button
          type="button"
          className="flow3d-appearance-close"
          aria-label="关闭外观设置"
          onClick={closeAppearance}
        >
          <CloseIcon />
        </button>
      </div>
      <div className="flow3d-appearance-section">
        <span className="flow3d-appearance-label">模型透明度（全部模型）</span>
        <div className="flow3d-opacity-row">
          <input
            type="range"
            className="flow3d-slider"
            min={0}
            max={maxTransparency}
            step={5}
            value={clampedTransparency}
            disabled={readOnly}
            aria-label="模型透明度"
            onChange={(event) => {
              const value = Number(event.target.value)
              setNodeOpacity(1 - value / 100)
            }}
          />
          <span className="flow3d-opacity-value">{clampedTransparency}%</span>
        </div>
      </div>
    </aside>
  )
}
