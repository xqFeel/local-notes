import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'

/** Thin portal wrapper so the preview card can live on document.body. */
export function ModallessPortal({ children }: { children: ReactNode }) {
  return createPortal(children, document.body)
}
