import { OpenDocIcon, Tooltip } from '@local-notes/ui'
import type { RefObject } from 'react'
import { ModallessPortal } from './ModallessPortal'

export interface DocumentCardPopoverViewProps {
  open: boolean
  x: number
  y: number
  title: string
  excerpt: string
  canOpen: boolean
  onOpen: () => void
  cardRef: RefObject<HTMLElement>
}

/** Presentational document preview card rendered in a body portal. */
export function DocumentCardPopoverView({
  open,
  x,
  y,
  title,
  excerpt,
  canOpen,
  onOpen,
  cardRef,
}: DocumentCardPopoverViewProps) {
  if (!open) return null
  return (
    <ModallessPortal>
      <article
        ref={cardRef}
        className="doc-card"
        style={{ left: `${x}px`, top: `${y}px` }}
        role="dialog"
        aria-label="文档预览"
      >
        <header className="doc-card-head">
          <h2 className="doc-card-title" title={title}>
            {title}
          </h2>
          <span className="doc-card-actions">
            <Tooltip content="打开文档">
              <button
                type="button"
                className="doc-card-icon doc-card-open"
                aria-label="打开文档"
                disabled={!canOpen}
                onClick={(event) => {
                  event.stopPropagation()
                  onOpen()
                }}
              >
                <OpenDocIcon width={16} height={16} />
              </button>
            </Tooltip>
            <span className="doc-card-icon" title="更多" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
                <circle cx="5" cy="12" r="1.7" />
                <circle cx="12" cy="12" r="1.7" />
                <circle cx="19" cy="12" r="1.7" />
              </svg>
            </span>
          </span>
        </header>
        <p className="doc-card-excerpt">{excerpt}</p>
      </article>
    </ModallessPortal>
  )
}
