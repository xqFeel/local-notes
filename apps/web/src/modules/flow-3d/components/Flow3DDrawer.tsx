import { CloseIcon, Tooltip } from '@local-notes/ui'
import clsx from 'clsx'
import { useEffect, useState } from 'react'
import {
  FLOW3D_EDGE_THEMES,
  FLOW3D_NODE_THEMES,
  type Flow3DEdgeColorType,
} from '../model/presets'
import {
  FLOW3D_EDGE_SHAPES,
  FLOW3D_PRIMITIVES,
  MIN_NODE_OPACITY,
  type Flow3DEdgeShape,
  type Flow3DPrimitive,
} from '../model/types'
import { useFlow3DStore } from '../store/flow3dStore'

/** Global transform switches shared by model and Frame drawers. */
function TransformSwitches() {
  const readOnly = useFlow3DStore((state) => state.readOnly)
  const moveEnabled = useFlow3DStore((state) => state.moveEnabled)
  const scaleEnabled = useFlow3DStore((state) => state.scaleEnabled)
  const resizeEnabled = useFlow3DStore((state) => state.resizeEnabled)
  const setMoveEnabled = useFlow3DStore((state) => state.setMoveEnabled)
  const setScaleEnabled = useFlow3DStore((state) => state.setScaleEnabled)
  const setResizeEnabled = useFlow3DStore((state) => state.setResizeEnabled)

  return (
    <section className="flow3d-drawer-section">
      <span className="flow3d-drawer-label">变换（全部对象）</span>
      <div className="flow3d-switch-list">
        <button
          type="button"
          role="switch"
          aria-checked={moveEnabled}
          className={clsx('flow3d-switch-row', moveEnabled && 'active')}
          disabled={readOnly}
          onClick={() => setMoveEnabled(!moveEnabled)}
        >
          <span>移动</span>
          <span className="flow3d-switch-track" aria-hidden="true">
            <span className="flow3d-switch-thumb" />
          </span>
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={scaleEnabled}
          className={clsx('flow3d-switch-row', scaleEnabled && 'active')}
          disabled={readOnly}
          onClick={() => setScaleEnabled(!scaleEnabled)}
        >
          <span>缩放</span>
          <span className="flow3d-switch-track" aria-hidden="true">
            <span className="flow3d-switch-thumb" />
          </span>
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={resizeEnabled}
          className={clsx('flow3d-switch-row', resizeEnabled && 'active')}
          disabled={readOnly}
          onClick={() => setResizeEnabled(!resizeEnabled)}
        >
          <span>调整尺寸</span>
          <span className="flow3d-switch-track" aria-hidden="true">
            <span className="flow3d-switch-thumb" />
          </span>
        </button>
      </div>
    </section>
  )
}

/** Right-top inspector: label/opacity/color/shape for models plus global transform switches. */
export function Flow3DDrawer() {
  const selected = useFlow3DStore((state) => state.selected)
  const nodes = useFlow3DStore((state) => state.nodes)
  const edges = useFlow3DStore((state) => state.edges)
  const frames = useFlow3DStore((state) => state.frames)
  const readOnly = useFlow3DStore((state) => state.readOnly)
  const globalOpacity = useFlow3DStore((state) => state.nodeOpacity)
  const select = useFlow3DStore((state) => state.select)
  const setNodeLabel = useFlow3DStore((state) => state.setNodeLabel)
  const setNodeTheme = useFlow3DStore((state) => state.setNodeTheme)
  const setNodeOpacity = useFlow3DStore((state) => state.setNodeOpacity)
  const setNodePrimitive = useFlow3DStore((state) => state.setNodePrimitive)
  const setEdgeType = useFlow3DStore((state) => state.setEdgeType)
  const setEdgeShape = useFlow3DStore((state) => state.setEdgeShape)

  const selectedNode =
    selected?.kind === 'node' ? nodes.find((node) => node.id === selected.id) ?? null : null
  const selectedEdge =
    selected?.kind === 'edge' ? edges.find((edge) => edge.id === selected.id) ?? null : null
  const selectedFrame =
    selected?.kind === 'frame' ? frames.find((frame) => frame.id === selected.id) ?? null : null
  const open = Boolean(selectedNode || selectedEdge || selectedFrame)
  const [labelDraft, setLabelDraft] = useState('')

  const selectedNodeId = selectedNode?.id ?? null
  const selectedNodeLabel = selectedNode?.label ?? ''
  useEffect(() => {
    setLabelDraft(selectedNodeLabel)
  }, [selectedNodeId, selectedNodeLabel])

  const transparency = Math.round((1 - globalOpacity) * 100)
  const maxTransparency = Math.round((1 - MIN_NODE_OPACITY) * 100)

  function confirmLabel() {
    if (!selectedNode || readOnly) return
    const next = labelDraft.trim()
    if (!next || next === selectedNode.label) {
      setLabelDraft(selectedNode.label)
      return
    }
    setNodeLabel(selectedNode.id, next)
  }

  return (
    <aside
      className={clsx('flow3d-drawer', open && 'open')}
      aria-label="3D 属性"
      aria-hidden={!open}
    >
      <div className="flow3d-drawer-head">
        <strong>{selectedNode ? '模型' : selectedEdge ? '连线' : 'Frame'}</strong>
        <button
          type="button"
          className="flow3d-drawer-close"
          aria-label="关闭属性面板"
          onClick={() => select(null)}
        >
          <CloseIcon />
        </button>
      </div>

      {selectedNode ? (
        <>
          <section className="flow3d-drawer-section">
            <span className="flow3d-drawer-label">文本</span>
            <div className="flow3d-label-editor">
              <input
                type="text"
                className="flow3d-label-input"
                value={labelDraft}
                disabled={readOnly}
                aria-label="模型文本"
                placeholder="输入模型文本"
                onChange={(event) => setLabelDraft(event.target.value)}
                onKeyDown={(event) => {
                  event.stopPropagation()
                  if (event.nativeEvent.isComposing) return
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    confirmLabel()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    setLabelDraft(selectedNode.label)
                    event.currentTarget.blur()
                  }
                }}
              />
              <Tooltip content="确认文本（Enter）">
                <button
                  type="button"
                  className={clsx(
                    'flow3d-label-confirm',
                    labelDraft.trim() &&
                      labelDraft.trim() !== selectedNode.label &&
                      'ready',
                  )}
                  aria-label="确认修改文本"
                  disabled={readOnly || !labelDraft.trim()}
                  onClick={confirmLabel}
                >
                  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="m3.2 8.4 3 3 6.6-6.8"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </Tooltip>
            </div>
          </section>

          <section className="flow3d-drawer-section">
            <span className="flow3d-drawer-label">颜色</span>
            <div className="flow3d-swatches" role="group" aria-label="模型颜色">
              {FLOW3D_NODE_THEMES.map((theme) => (
                <Tooltip key={theme.id} content={theme.label}>
                  <button
                    type="button"
                    className={clsx(
                      'flow3d-swatch',
                      selectedNode.theme === theme.id && 'active',
                    )}
                    style={{ background: theme.color }}
                    aria-label={theme.label}
                    aria-pressed={selectedNode.theme === theme.id}
                    disabled={readOnly}
                    onClick={() => setNodeTheme(selectedNode.id, theme.id)}
                  />
                </Tooltip>
              ))}
            </div>
          </section>

          <section className="flow3d-drawer-section">
            <span className="flow3d-drawer-label">形状</span>
            <div className="flow3d-shape-list" role="group" aria-label="模型形状">
              {FLOW3D_PRIMITIVES.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={clsx(
                    'flow3d-shape-option',
                    selectedNode.primitive === item.value && 'active',
                  )}
                  aria-pressed={selectedNode.primitive === item.value}
                  disabled={readOnly}
                  onClick={() =>
                    setNodePrimitive(selectedNode.id, item.value as Flow3DPrimitive)
                  }
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>

          <section className="flow3d-drawer-section">
            <span className="flow3d-drawer-label">透明度（全部模型）</span>
            <div className="flow3d-opacity-row">
              <input
                type="range"
                className="flow3d-slider"
                min={0}
                max={maxTransparency}
                step={5}
                value={Math.min(maxTransparency, Math.max(0, transparency))}
                disabled={readOnly}
                aria-label="模型透明度"
                onChange={(event) => {
                  const value = Number(event.target.value)
                  setNodeOpacity(1 - value / 100)
                }}
              />
              <span className="flow3d-opacity-value">
                {Math.min(maxTransparency, Math.max(0, transparency))}%
              </span>
            </div>
          </section>

          <TransformSwitches />
        </>
      ) : null}

      {selectedFrame ? <TransformSwitches /> : null}

      {selectedEdge ? (
        <>
          <section className="flow3d-drawer-section">
            <span className="flow3d-drawer-label">颜色</span>
            <div className="flow3d-swatches" role="group" aria-label="连线颜色">
              {FLOW3D_EDGE_THEMES.map((option) => {
                return (
                  <Tooltip key={option.id} content={option.label}>
                    <button
                      type="button"
                      className={clsx(
                        'flow3d-swatch',
                        selectedEdge.type === option.id && 'active',
                      )}
                      style={{ background: option.color }}
                      aria-label={option.label}
                      aria-pressed={selectedEdge.type === option.id}
                      disabled={readOnly}
                      onClick={() => setEdgeType(selectedEdge.id, option.id as Flow3DEdgeColorType)}
                    />
                  </Tooltip>
                )
              })}
            </div>
          </section>

          <section className="flow3d-drawer-section">
            <span className="flow3d-drawer-label">形状</span>
            <div className="flow3d-shape-list" role="group" aria-label="连线形状">
              {FLOW3D_EDGE_SHAPES.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={clsx(
                    'flow3d-shape-option',
                    selectedEdge.edgeShape === item.value && 'active',
                  )}
                  aria-pressed={selectedEdge.edgeShape === item.value}
                  disabled={readOnly}
                  onClick={() => setEdgeShape(selectedEdge.id, item.value as Flow3DEdgeShape)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </aside>
  )
}
