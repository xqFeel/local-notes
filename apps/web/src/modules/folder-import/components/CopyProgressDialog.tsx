import { AlertTriangleIcon, Button, Modal } from '@local-notes/ui'
import clsx from 'clsx'
import { useId } from 'react'
import { formatBytes } from '../model/format'
import type { CopyTaskStatus } from '../model/types'

export interface CopyProgressDialogProps {
  status: CopyTaskStatus
  cancelling: boolean
  pollError: string
  onCancel: () => void
  onClose: () => void
}

const ACTIVE_STATES = new Set(['pending', 'copying', 'finalizing', 'indexing'])

function stateLabel(state: CopyTaskStatus['state']): string {
  if (state === 'pending') return '准备复制…'
  if (state === 'copying') return '正在复制文件…'
  if (state === 'finalizing') return '正在整理并检查 note_id…'
  if (state === 'indexing') return '正在建立索引…'
  if (state === 'done') return '拷贝完成'
  if (state === 'failed') return '拷贝失败'
  return '已取消拷贝'
}

/** Modal that follows an asynchronous copy task and allows cancelling it. */
export function CopyProgressDialog({
  status,
  cancelling,
  pollError,
  onCancel,
  onClose,
}: CopyProgressDialogProps) {
  const titleId = useId()
  const active = ACTIVE_STATES.has(status.state)
  const percent =
    status.percent ??
    (status.totalBytes > 0
      ? Math.min(100, Math.round((status.copiedBytes / status.totalBytes) * 1000) / 10)
      : status.state === 'done'
        ? 100
        : 0)

  return (
    <Modal
      open
      onClose={active ? undefined : onClose}
      overlayClassName="folder-import-overlay"
      className="folder-import-panel copy-progress-panel"
      labelledBy={titleId}
    >
      <header className="folder-import-head">
        <h2 id={titleId}>拷贝到库中</h2>
        <p className="folder-import-selected">
          <span>目标：</span>
          <code>vault/{status.targetName ?? ''}</code>
        </p>
      </header>

      <div className="copy-progress-body">
        <div className="copy-progress-status-row" role="status" aria-live="polite">
          <span
            className={clsx(
              'copy-progress-state',
              status.state === 'done' && 'success',
              (status.state === 'failed' || status.state === 'cancelled') && 'danger',
            )}
          >
            {stateLabel(status.state)}
          </span>
          <span className="copy-progress-percent">{Math.round(percent)}%</span>
        </div>
        <div
          className="copy-progress-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          aria-label="拷贝进度"
        >
          <div className="copy-progress-fill" style={{ width: `${Math.min(100, percent)}%` }} />
        </div>

        <dl className="copy-progress-stats">
          <div>
            <dt>文件</dt>
            <dd>
              {status.copiedFiles} / {status.totalFiles}
            </dd>
          </div>
          <div>
            <dt>大小</dt>
            <dd>
              {formatBytes(status.copiedBytes)} / {formatBytes(status.totalBytes)}
            </dd>
          </div>
        </dl>

        {active && status.currentPath ? (
          <p className="copy-progress-current" title={status.currentPath}>
            当前：<code>{status.currentPath}</code>
          </p>
        ) : null}

        {status.state === 'done' ? (
          <div className="folder-import-alert success">
            <p>
              已复制 {status.copiedFiles} 个文件，共 {formatBytes(status.copiedBytes)}。
              {status.duplicateNoteIds
                ? ` 已为 ${status.duplicateNoteIds} 个重复 note_id 生成新的 note_id。`
                : ''}
            </p>
          </div>
        ) : null}

        {status.state === 'failed' ? (
          <div className="folder-import-alert danger" role="alert">
            <AlertTriangleIcon />
            <p>{status.error || '拷贝失败，请重试。'}</p>
          </div>
        ) : null}

        {status.state === 'cancelled' ? (
          <p className="folder-import-hint">拷贝已取消，临时文件已清理。</p>
        ) : null}

        {pollError ? (
          <p className="folder-import-error" role="alert">
            {pollError}
          </p>
        ) : null}
      </div>

      <footer className="folder-import-actions">
        {active ? (
          <Button
            variant="secondary"
            disabled={cancelling || status.state === 'indexing' || status.state === 'finalizing'}
            onClick={onCancel}
          >
            {cancelling ? '正在取消…' : '取消拷贝'}
          </Button>
        ) : null}
        <Button variant={active ? 'secondary' : 'primary'} disabled={active} onClick={onClose}>
          {active ? '复制中…' : '完成'}
        </Button>
      </footer>
    </Modal>
  )
}
