import { Button, Modal } from '@custom-notes/ui'
import { useEffect, useId, useState } from 'react'

export interface MoveDirectoryOption {
  path: string
  label: string
}

export interface MoveDialogProps {
  open: boolean
  nodeName: string
  options: MoveDirectoryOption[]
  busy?: boolean
  error?: string
  onConfirm: (targetDir: string) => void
  onCancel: () => void
}

/** Accessible directory picker available from the tree menu (keyboard alternative to drag-move). */
export function MoveDialog({
  open,
  nodeName,
  options,
  busy = false,
  error = '',
  onConfirm,
  onCancel,
}: MoveDialogProps) {
  const titleId = useId()
  const selectId = useId()
  const [target, setTarget] = useState('')

  useEffect(() => {
    if (!open) return
    setTarget(options[0]?.path ?? '')
    // Reset the default only when the dialog opens or its source node changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, nodeName])

  return (
    <Modal
      open={open}
      onClose={onCancel}
      overlayClassName="flow-create-overlay"
      className="move-dialog-panel"
      labelledBy={titleId}
      closeOnBackdrop
    >
      <h2 id={titleId}>移动“{nodeName}”</h2>
      <label className="move-dialog-field" htmlFor={selectId}>
        <span>目标目录</span>
        <select
          id={selectId}
          value={target}
          disabled={busy || !options.length}
          onChange={(event) => setTarget(event.target.value)}
        >
          {options.length ? (
            options.map((option) => (
              <option key={option.path || '__root__'} value={option.path}>
                {option.label}
              </option>
            ))
          ) : (
            <option value="">没有可移动到的目录</option>
          )}
        </select>
      </label>
      {error ? <p className="move-dialog-error">{error}</p> : null}
      <div className="flow-create-actions">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          取消
        </Button>
        <Button
          variant="primary"
          disabled={busy || !options.length}
          onClick={() => onConfirm(target)}
        >
          {busy ? '移动中…' : '移动'}
        </Button>
      </div>
    </Modal>
  )
}
