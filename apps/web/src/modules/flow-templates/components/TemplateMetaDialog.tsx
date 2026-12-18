import { Button, Input, Modal } from '@custom-notes/ui'
import { useEffect, useId, useState } from 'react'

export interface TemplateMetaDialogProps {
  open: boolean
  title: string
  initialName: string
  initialDescription: string
  confirmText?: string
  busy?: boolean
  error?: string
  onConfirm: (name: string, description: string) => void
  onCancel: () => void
}

/** Modal for editing template name and description. */
export function TemplateMetaDialog({
  open,
  title,
  initialName,
  initialDescription,
  confirmText = '保存',
  busy = false,
  error = '',
  onConfirm,
  onCancel,
}: TemplateMetaDialogProps) {
  const titleId = useId()
  const [name, setName] = useState(initialName)
  const [description, setDescription] = useState(initialDescription)
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    if (!open) return
    setName(initialName)
    setDescription(initialDescription)
    setLocalError('')
  }, [open, initialName, initialDescription])

  function submit() {
    const trimmed = name.trim()
    if (!trimmed) {
      setLocalError('请输入模板名称')
      return
    }
    setLocalError('')
    onConfirm(trimmed, description.trim())
  }

  return (
    <Modal
      open={open}
      onClose={onCancel}
      overlayClassName="flow-create-overlay"
      className="template-meta-panel"
      labelledBy={titleId}
      closeOnBackdrop
    >
      <h2 id={titleId}>{title}</h2>
      <label className="template-meta-field">
        <span>模板名称</span>
        <Input
          value={name}
          autoFocus
          spellCheck={false}
          onChange={(event) => {
            setName(event.target.value)
            if (localError) setLocalError('')
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              submit()
            }
          }}
        />
      </label>
      <label className="template-meta-field">
        <span>模板描述</span>
        <textarea
          value={description}
          rows={3}
          spellCheck={false}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      {localError || error ? (
        <p className="flow-create-error" role="alert">
          {localError || error}
        </p>
      ) : null}
      <div className="flow-create-actions">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          取消
        </Button>
        <Button variant="primary" disabled={busy} onClick={submit}>
          {busy ? '保存中…' : confirmText}
        </Button>
      </div>
    </Modal>
  )
}
