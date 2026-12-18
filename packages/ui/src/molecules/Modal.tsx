import clsx from 'clsx'
import { useEffect, useRef } from 'react'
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

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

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
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  const escapeRef = useRef(closeOnEscape)
  onCloseRef.current = onClose
  escapeRef.current = closeOnEscape

  useEffect(() => {
    if (!open) return
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const frame = window.requestAnimationFrame(() => {
      const panel = panelRef.current
      if (!panel) return
      if (!panel.contains(document.activeElement)) {
        const first = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).find(
          (item) => item.getClientRects().length > 0,
        )
        ;(first ?? panel).focus()
      }
    })

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && escapeRef.current && onCloseRef.current) {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (item) => item.getClientRects().length > 0,
      )
      if (!items.length) {
        event.preventDefault()
        panel.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (!first || !last) return
      if (event.shiftKey) {
        if (document.activeElement === first || !panel.contains(document.activeElement)) {
          event.preventDefault()
          last.focus()
        }
      } else if (document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKey, true)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('keydown', handleKey, true)
      if (previous?.isConnected) previous.focus()
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <div
      className={clsx('ui-modal-overlay', overlayClassName)}
      onPointerDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose?.()
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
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
