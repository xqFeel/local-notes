import { Button, CloseIcon, Modal } from '@custom-notes/ui'
import { useId } from 'react'

export interface AttachmentItem {
  name: string
  path: string
  size: number
  referenced: boolean
}

export interface AttachmentDialogProps {
  open: boolean
  items: AttachmentItem[]
  assetsPath: string
  onClose: () => void
  onReveal: (path: string) => void
}

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

/** Presentational related-attachments dialog. */
export function AttachmentDialog({
  open,
  items,
  assetsPath,
  onClose,
  onReveal,
}: AttachmentDialogProps) {
  const titleId = useId()
  return (
    <Modal
      open={open}
      onClose={onClose}
      overlayClassName="attachment-overlay"
      className="attachment-panel"
      labelledBy={titleId}
    >
      <header className="attachment-head">
        <h2 id={titleId}>相关附件</h2>
        <button type="button" className="attachment-close" aria-label="关闭" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>

      {assetsPath ? (
        <p className="attachment-assets">
          <span>assets 目录：{assetsPath}</span>
          <button type="button" className="link-button" onClick={() => onReveal(assetsPath)}>
            打开
          </button>
        </p>
      ) : null}

      {items.length ? (
        <ul className="attachment-list">
          {items.map((item) => (
            <li key={item.path}>
              <button type="button" className="attachment-row" onClick={() => onReveal(item.path)}>
                <span className="attachment-name">{item.name}</span>
                <span className="attachment-meta">
                  {formatSize(item.size)}
                  {item.referenced ? (
                    <span className="attachment-used">已引用</span>
                  ) : (
                    <span className="attachment-unused">未引用</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="attachment-empty">当前文档没有附件。</p>
      )}

      <footer className="attachment-foot">
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </footer>
    </Modal>
  )
}
