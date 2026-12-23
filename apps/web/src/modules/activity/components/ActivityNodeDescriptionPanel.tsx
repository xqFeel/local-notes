import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface DescriptionAnchor {
  left: number
  top: number
  bottom: number
}

export interface ActivityNodeDescriptionPanelProps {
  anchor: DescriptionAnchor
  title: string
  value: string
  readOnly?: boolean
  onChange: (value: string) => void
  onRemove?: () => void
  onClose: () => void
}

/** Floating auxiliary description panel anchored to a node tab. */
export function ActivityNodeDescriptionPanel({
  anchor,
  title,
  value,
  readOnly = false,
  onChange,
  onRemove,
  onClose,
}: ActivityNodeDescriptionPanelProps) {
  const [draft, setDraft] = useState(value)
  const draftRef = useRef(value)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  valueRef.current = value

  useEffect(() => {
    return () => {
      if (draftRef.current !== valueRef.current) {
        onChangeRef.current(draftRef.current)
      }
    }
  }, [])

  function commit() {
    if (draftRef.current !== valueRef.current) {
      onChangeRef.current(draftRef.current)
      valueRef.current = draftRef.current
    }
  }

  const width = 288
  const height = 260
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))
  const top =
    anchor.bottom + 8 + height > window.innerHeight
      ? Math.max(8, anchor.top - height - 8)
      : anchor.bottom + 8

  return createPortal(
    <div
      className="node-desc-popover"
      style={{ left: `${left}px`, top: `${top}px` }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <header className="node-desc-head">
        <strong>{title}</strong>
        <div className="node-desc-actions">
          {!readOnly && onRemove ? (
            <button type="button" className="node-desc-remove" onClick={onRemove}>
              删除
            </button>
          ) : null}
          <button
            type="button"
            className="node-desc-close"
            aria-label="关闭说明"
            title="关闭"
            onClick={() => {
              commit()
              onClose()
            }}
          >
            ×
          </button>
          <button
            type="button"
            className="node-desc-confirm"
            aria-label="保存说明"
            title="保存"
            onClick={() => {
              commit()
              onClose()
            }}
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="m3.5 8.4 3 3 6-6.8"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </header>
      <textarea
        className="node-desc-input"
        value={draft}
        readOnly={readOnly}
        placeholder="填写说明…"
        spellCheck={false}
        autoFocus
        onChange={(event) => {
          setDraft(event.target.value)
          draftRef.current = event.target.value
        }}
        onBlur={commit}
      />
    </div>,
    document.body,
  )
}
