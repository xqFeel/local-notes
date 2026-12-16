import { createPortal } from 'react-dom'

export type NoticeKind = 'info' | 'success' | 'error'

export interface NoticeItem {
  id: number
  kind: NoticeKind
  message: string
}

export interface NoticeStackProps {
  items: NoticeItem[]
  onDismiss: (id: number) => void
}

export function NoticeStack({ items, onDismiss }: NoticeStackProps) {
  return createPortal(
    <div className="notice-stack" aria-live="polite">
      {items.map((item) => (
        <div
          key={item.id}
          className={`notice-item notice-${item.kind}`}
          role="status"
          onClick={() => onDismiss(item.id)}
        >
          {item.message}
        </div>
      ))}
    </div>,
    document.body,
  )
}
