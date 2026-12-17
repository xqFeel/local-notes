import { DocumentSkeleton } from '@custom-notes/ui'
import type { ReactNode } from 'react'
import type { ViewMode } from './DocumentTopbar'

export interface DocumentNoticeWarning {
  code: string
  message: string
  line: number
}

export interface DocumentViewProps {
  topbar: ReactNode
  error: string
  notice: string
  warnings: DocumentNoticeWarning[]
  externalChange: boolean
  conflict: boolean
  loading: boolean
  view: ViewMode
  body: ReactNode
  outline: ReactNode
  onJumpToLine: (line: number) => void
  onReload: () => void
  onDismissExternalChange: () => void
  onOverwrite: () => void
  onReloadConflict: () => void
}

/** Presentational document page: banners plus the active view slot. */
export function DocumentView({
  topbar,
  error,
  notice,
  warnings,
  externalChange,
  conflict,
  loading,
  view,
  body,
  outline,
  onJumpToLine,
  onReload,
  onDismissExternalChange,
  onOverwrite,
  onReloadConflict,
}: DocumentViewProps) {
  return (
    <section className="doc-view">
      {topbar}

      {error ? <p className="doc-error">{error}</p> : null}
      {notice ? <p className="doc-notice success">{notice}</p> : null}
      {warnings.length ? (
        <p className="doc-notice">
          {warnings.map((warning) => (
            <span key={`${warning.code}:${warning.line}`}>
              {warning.message}
              <button className="link-button" onClick={() => onJumpToLine(warning.line)}>
                第 {warning.line} 行
              </button>
            </span>
          ))}
        </p>
      ) : null}
      {externalChange ? (
        <p className="doc-notice">
          磁盘内容已更新，当前有未保存修改。
          <button className="link-button" onClick={onReload}>
            重新加载
          </button>
          <button className="link-button" onClick={onDismissExternalChange}>
            保留修改
          </button>
        </p>
      ) : null}
      {conflict ? (
        <p className="doc-notice">
          磁盘内容已被外部修改，自动保存已暂停。
          <button className="link-button" onClick={onOverwrite}>
            用当前内容覆盖磁盘
          </button>
          <button className="link-button" onClick={onReloadConflict}>
            重新加载磁盘内容
          </button>
        </p>
      ) : null}

      {loading ? (
        <div className="doc-empty">
          <DocumentSkeleton label="正在加载文档…" />
        </div>
      ) : (
        <div className="doc-body">
          <div
            className={
              view === 'graph'
                ? 'doc-main doc-graph-main'
                : view === 'activity'
                  ? 'doc-main doc-activity-main'
                  : 'doc-main'
            }
          >
            {body}
          </div>
          {view === 'document' ? outline : null}
        </div>
      )}
    </section>
  )
}
