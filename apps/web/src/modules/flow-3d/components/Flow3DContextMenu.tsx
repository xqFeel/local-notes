import { Tooltip } from '@local-notes/ui'
import clsx from 'clsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  FLOW3D_EDGE_THEMES,
  FLOW3D_NODE_THEMES,
  type Flow3DEdgeColorType,
} from '../model/presets'
import {
  FLOW3D_PRIMITIVES,
  type Flow3DPrimitive,
} from '../model/types'
import { useFlow3DStore } from '../store/flow3dStore'

function MoveIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 3v14M3 10h14"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="m10 3-2.2 2.2M10 3l2.2 2.2M10 17l-2.2-2.2M10 17l2.2-2.2M3 10l2.2-2.2M3 10l2.2 2.2M17 10l-2.2-2.2M17 10l-2.2 2.2"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ScaleIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect
        x="3.5"
        y="3.5"
        width="13"
        height="13"
        rx="1.8"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeDasharray="2.6 2"
      />
      <path
        d="M7.2 12.8 12.8 7.2M9.2 7.2h3.6v3.6M10.8 12.8H7.2V9.2"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ResizeIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect
        x="4"
        y="4"
        width="12"
        height="12"
        rx="1.6"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      {[
        [4, 4],
        [16, 4],
        [4, 16],
        [16, 16],
      ].map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.6" fill="currentColor" />
      ))}
    </svg>
  )
}

function FocusIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="4.1" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="10" cy="10" r="1.2" fill="currentColor" />
      <path
        d="M10 2.8v3M10 14.2v3M2.8 10h3M14.2 10h3"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  )
}

interface MenuIconButtonProps {
  label: string
  active?: boolean
  disabled?: boolean
  disabledReason?: string
  onClick: () => void
  children: React.ReactNode
}

function MenuIconButton({
  label,
  active = false,
  disabled = false,
  disabledReason,
  onClick,
  children,
}: MenuIconButtonProps) {
  const tooltip = disabled && disabledReason ? disabledReason : label
  const button = (
    <button
      type="button"
      className={clsx('flow3d-context-icon', active && 'active')}
      aria-label={label}
      aria-pressed={active}
      title={disabled ? tooltip : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
  if (disabled) {
    return (
      <Tooltip content={tooltip}>
        <span className="flow3d-context-icon-wrap">{button}</span>
      </Tooltip>
    )
  }
  return <Tooltip content={tooltip}>{button}</Tooltip>
}

/** Right-click popover for picking per-object transform actions and appearance. */
export function Flow3DContextMenu() {
  const contextMenu = useFlow3DStore((state) => state.contextMenu)
  const nodes = useFlow3DStore((state) => state.nodes)
  const edges = useFlow3DStore((state) => state.edges)
  const frames = useFlow3DStore((state) => state.frames)
  const readOnly = useFlow3DStore((state) => state.readOnly)
  const moveEnabled = useFlow3DStore((state) => state.moveEnabled)
  const scaleEnabled = useFlow3DStore((state) => state.scaleEnabled)
  const resizeEnabled = useFlow3DStore((state) => state.resizeEnabled)
  const focusTarget = useFlow3DStore((state) => state.focusTarget)
  const setMoveEnabled = useFlow3DStore((state) => state.setMoveEnabled)
  const setScaleEnabled = useFlow3DStore((state) => state.setScaleEnabled)
  const setResizeEnabled = useFlow3DStore((state) => state.setResizeEnabled)
  const toggleCameraFocus = useFlow3DStore((state) => state.toggleCameraFocus)
  const setNodeTheme = useFlow3DStore((state) => state.setNodeTheme)
  const setNodePrimitive = useFlow3DStore((state) => state.setNodePrimitive)
  const setNodeLabel = useFlow3DStore((state) => state.setNodeLabel)
  const setEdgeType = useFlow3DStore((state) => state.setEdgeType)
  const menuRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: 0, top: 0 })
  const [labelDraft, setLabelDraft] = useState('')

  const target = contextMenu?.target ?? null
  const node =
    target?.kind === 'node'
      ? nodes.find((item) => item.id === target.id) ?? null
      : null
  const frame =
    target?.kind === 'frame'
      ? frames.find((item) => item.id === target.id) ?? null
      : null
  const edge =
    target?.kind === 'edge'
      ? edges.find((item) => item.id === target.id) ?? null
      : null
  const open = Boolean(contextMenu && (node || frame || edge))

  const nodeId = node?.id ?? null
  const nodeLabel = node?.label ?? ''
  useEffect(() => {
    setLabelDraft(nodeLabel)
  }, [nodeId, nodeLabel])

  function confirmLabel() {
    if (!node || readOnly) return
    const next = labelDraft.trim()
    if (!next || next === node.label) {
      setLabelDraft(node.label)
      return
    }
    setNodeLabel(node.id, next)
  }

  useLayoutEffect(() => {
    if (!contextMenu) return
    const rect = menuRef.current?.getBoundingClientRect()
    const width = rect?.width ?? 236
    const height = rect?.height ?? 240
    const margin = 8
    setPosition({
      left: Math.max(
        margin,
        Math.min(contextMenu.x, window.innerWidth - width - margin),
      ),
      top: Math.max(
        margin,
        Math.min(contextMenu.y, window.innerHeight - height - margin),
      ),
    })
  }, [contextMenu, node?.id, frame?.id, edge?.id])

  useEffect(() => {
    if (!contextMenu) return
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return
      useFlow3DStore.getState().closeContextMenu()
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      const element = event.target instanceof HTMLElement ? event.target : null
      if (
        element &&
        (element.tagName === 'INPUT' ||
          element.tagName === 'TEXTAREA' ||
          element.isContentEditable)
      ) {
        return
      }
      if (event.key === 'Escape') useFlow3DStore.getState().closeContextMenu()
    }
    const handleContextMenu = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) {
        event.preventDefault()
        return
      }
      const element = event.target instanceof Element ? event.target : null
      if (element?.closest('.flow3d-canvas')) return
      useFlow3DStore.getState().closeContextMenu()
    }
    window.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('keydown', handleKeyDown, true)
    window.addEventListener('contextmenu', handleContextMenu)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('keydown', handleKeyDown, true)
      window.removeEventListener('contextmenu', handleContextMenu)
    }
  }, [contextMenu])

  if (!open || !contextMenu || !target) return null

  const focusActive = (kind: 'node' | 'frame', id: string) =>
    focusTarget?.kind === kind && focusTarget.id === id

  return (
    <div
      ref={menuRef}
      className="flow3d-context-menu"
      role="menu"
      style={{ left: position.left, top: position.top }}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {node ? (
        <>
          <div className="flow3d-context-icons" role="group" aria-label="模型变换">
            <MenuIconButton
              label="移动"
              active={moveEnabled}
              disabled={readOnly}
              onClick={() => setMoveEnabled(!moveEnabled)}
            >
              <MoveIcon />
            </MenuIconButton>
            <MenuIconButton
              label="缩放"
              active={scaleEnabled}
              disabled={readOnly}
              onClick={() => setScaleEnabled(!scaleEnabled)}
            >
              <ScaleIcon />
            </MenuIconButton>
            <MenuIconButton
              label="尺寸调整"
              active={resizeEnabled}
              disabled={
                readOnly ||
                (node.primitive !== 'box' &&
                  node.primitive !== 'roundedBox' &&
                  node.primitive !== 'cylinder')
              }
              disabledReason={
                readOnly
                  ? '只读模式不可调整尺寸'
                  : '球体和菱形不支持尺寸调整'
              }
              onClick={() => setResizeEnabled(!resizeEnabled)}
            >
              <ResizeIcon />
            </MenuIconButton>
            <MenuIconButton
              label="相机聚焦"
              active={focusActive('node', node.id)}
              onClick={() => toggleCameraFocus({ kind: 'node', id: node.id })}
            >
              <FocusIcon />
            </MenuIconButton>
          </div>

          <div className="flow3d-context-divider" />

          <div className="flow3d-context-section">
            <span className="flow3d-context-label">文本</span>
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
                    setLabelDraft(node.label)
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
                      labelDraft.trim() !== node.label &&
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
          </div>

          <div className="flow3d-context-section">
            <span className="flow3d-context-label">颜色</span>
            <div className="flow3d-swatches" role="group" aria-label="模型颜色">
              {FLOW3D_NODE_THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  className={clsx(
                    'flow3d-swatch',
                    node.theme === theme.id && 'active',
                  )}
                  style={{ background: theme.color }}
                  aria-label={theme.label}
                  aria-pressed={node.theme === theme.id}
                  title={theme.label}
                  disabled={readOnly}
                  onClick={() => setNodeTheme(node.id, theme.id)}
                />
              ))}
            </div>
          </div>

          <div className="flow3d-context-section">
            <span className="flow3d-context-label">形状</span>
            <div className="flow3d-shape-list" role="group" aria-label="模型形状">
              {FLOW3D_PRIMITIVES.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={clsx(
                    'flow3d-shape-option',
                    node.primitive === item.value && 'active',
                  )}
                  aria-pressed={node.primitive === item.value}
                  disabled={readOnly}
                  onClick={() =>
                    setNodePrimitive(node.id, item.value as Flow3DPrimitive)
                  }
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : null}

      {frame ? (
        <div className="flow3d-context-icons" role="group" aria-label="Frame 操作">
          <MenuIconButton
            label="移动"
            active={moveEnabled}
            disabled={readOnly}
            onClick={() => setMoveEnabled(!moveEnabled)}
          >
            <MoveIcon />
          </MenuIconButton>
          <MenuIconButton
            label="修改尺寸"
            active={resizeEnabled}
            disabled={readOnly}
            onClick={() => setResizeEnabled(!resizeEnabled)}
          >
            <ResizeIcon />
          </MenuIconButton>
          <MenuIconButton
            label="相机聚焦"
            active={focusActive('frame', frame.id)}
            onClick={() => toggleCameraFocus({ kind: 'frame', id: frame.id })}
          >
            <FocusIcon />
          </MenuIconButton>
        </div>
      ) : null}

      {edge ? (
        <div className="flow3d-context-section">
          <span className="flow3d-context-label">切换颜色</span>
          <div className="flow3d-swatches" role="group" aria-label="连线颜色">
            {FLOW3D_EDGE_THEMES.map((option) => (
              <button
                key={option.id}
                type="button"
                className={clsx(
                  'flow3d-swatch',
                  edge.type === option.id && 'active',
                )}
                style={{ background: option.color }}
                aria-label={option.label}
                aria-pressed={edge.type === option.id}
                title={option.label}
                disabled={readOnly}
                onClick={() =>
                  setEdgeType(edge.id, option.id as Flow3DEdgeColorType)
                }
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
