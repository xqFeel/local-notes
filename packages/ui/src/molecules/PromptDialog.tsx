import { useEffect, useId, useRef, useState } from 'react'
import { Button, Input } from '../atoms/controls'
import { Modal } from './Modal'

export interface PromptDialogProps {
  open: boolean
  title: string
  label?: string
  initial?: string
  confirmText?: string
  onConfirm: (value: string) => void
  onCancel: () => void
}

export function PromptDialog({
  open,
  title,
  label = '',
  initial = '',
  confirmText = '确定',
  onConfirm,
  onCancel,
}: PromptDialogProps) {
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    setValue(initial)
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open, initial])

  function confirm() {
    const next = value.trim()
    if (!next) return
    onConfirm(next)
  }

  return (
    <Modal
      open={open}
      onClose={onCancel}
      overlayClassName="prompt-overlay"
      className="prompt-panel"
      labelledBy={titleId}
    >
      <h2 id={titleId}>{title}</h2>
      {label ? (
        <label className="prompt-label" htmlFor="prompt-value">
          {label}
        </label>
      ) : null}
      <Input
        id="prompt-value"
        ref={inputRef}
        value={value}
        className="prompt-input"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            confirm()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
      />
      <div className="prompt-actions">
        <Button variant="secondary" className="prompt-cancel" onClick={onCancel}>
          取消
        </Button>
        <Button
          variant="primary"
          className="prompt-confirm"
          disabled={!value.trim()}
          onClick={confirm}
        >
          {confirmText}
        </Button>
      </div>
    </Modal>
  )
}
