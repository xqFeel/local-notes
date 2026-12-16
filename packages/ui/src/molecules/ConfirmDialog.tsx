import { useId } from 'react'
import { Modal } from './Modal'
import { Button } from '../atoms/controls'

export interface ConfirmDialogProps {
  open: boolean
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmText = '确定',
  cancelText = '取消',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId()

  return (
    <Modal
      open={open}
      onClose={onCancel}
      overlayClassName="confirm-overlay"
      className="confirm-panel"
      labelledBy={titleId}
    >
      <h2 id={titleId}>{title}</h2>
      <p className="confirm-message">{message}</p>
      <div className="confirm-actions">
        <Button variant="secondary" className="confirm-cancel" onClick={onCancel}>
          {cancelText}
        </Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          className="confirm-ok"
          onClick={onConfirm}
        >
          {confirmText}
        </Button>
      </div>
    </Modal>
  )
}
