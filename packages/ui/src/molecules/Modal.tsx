import clsx from 'clsx'
import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface ModalProps {
  open: boolean
  onClose?: () => void
  children: ReactNode
  className?: string
  overlayClassName?: string
  labelledBy?: string
  closeOnEscape?: boolean
  closeOnBackdrop?: boolean
}

/** Generic modal shell in the portal layer; content owns its own layout. */
export function Modal({
  open,
  onClose,
  children,
  className,
  overlayClassName,
  labelledBy,
  closeOnEscape = true,
  closeOnBackdrop = false,
}: ModalProps) {
  useEffect(() => {
    if (!open || !onClose || !closeOnEscape) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey, true)
    return () => document.removeEventListener('keydown', handleKey, true)
  }, [open, onClose, closeOnEscape])

  if (!open) return null

  return createPortal(
    <div
      className={clsx('ui-modal-overlay', overlayClassName)}
      onPointerDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose?.()
      }}
    >
      <div
        className={clsx('ui-modal-panel', className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}
