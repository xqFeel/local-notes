import {
  ActivityViewIcon,
  CodeViewIcon,
  DocumentViewIcon,
  DropdownMenu,
  EditIcon,
  GraphViewIcon,
  IconButton,
  MoreIcon,
  SidebarToggleIcon,
  StatusDot,
  type StatusTone,
} from '@custom-notes/ui'
import clsx from 'clsx'

export type ViewMode = 'document' | 'source' | 'graph' | 'activity'

export interface DocumentTopbarProps {
  view: ViewMode
  title: string
  sidebarCollapsed?: boolean
  onToggleSidebar?: () => void
  dirty?: boolean
  saving?: boolean
  conflict?: boolean
  hasSaved?: boolean
  canDownload?: boolean
  hasAttachments?: boolean
  onChangeView: (view: ViewMode) => void
  onEditTitle: () => void
  onDownload: () => void
  onRename: () => void
  onAttachments: () => void
  onDelete: () => void
}

const VIEW_BUTTONS: Array<{
  value: ViewMode
  title: string
  Icon: typeof CodeViewIcon
}> = [
  { value: 'source', title: '源码', Icon: CodeViewIcon },
  { value: 'document', title: '文档', Icon: DocumentViewIcon },
  { value: 'graph', title: '图谱', Icon: GraphViewIcon },
]

function statusOf(props: DocumentTopbarProps): { key: string; label: string; tone: StatusTone } {
  if (props.conflict) return { key: 'conflict', label: '冲突：未写入', tone: 'danger' }
  if (props.saving) return { key: 'saving', label: '保存中…', tone: 'saving' }
  if (props.dirty) return { key: 'dirty', label: '未保存', tone: 'dirty' }
  if (props.hasSaved) return { key: 'saved', label: '已保存', tone: 'success' }
  return { key: 'clean', label: '未修改', tone: 'success' }
}

/** Presentational document top bar with view switcher and actions. */
export function DocumentTopbar(props: DocumentTopbarProps) {
  const {
    view,
    title,
    sidebarCollapsed = false,
    onToggleSidebar,
    canDownload = true,
    hasAttachments = false,
    onChangeView,
    onEditTitle,
    onDownload,
    onRename,
    onAttachments,
    onDelete,
  } = props
  const status = statusOf(props)

  return (
    <header className="doc-topbar">
      <div className="topbar-left">
        {sidebarCollapsed && onToggleSidebar ? (
          <IconButton
            label="展开目录"
            className="topbar-sidebar-toggle"
            onClick={onToggleSidebar}
          >
            <SidebarToggleIcon collapsed />
          </IconButton>
        ) : null}

        <div className="structure-switch">
          <button
            type="button"
            title="结构化"
            aria-label="结构化"
            className={clsx(view === 'activity' && 'active')}
            onClick={() => onChangeView('activity')}
          >
            <ActivityViewIcon />
          </button>
        </div>

        <div className="view-switch" role="tablist" aria-label="视图">
          {VIEW_BUTTONS.map(({ value, title: label, Icon }) => (
            <button
              key={value}
              type="button"
              title={label}
              aria-label={label}
              className={clsx(view === value && 'active')}
              onClick={() => onChangeView(value)}
            >
              <Icon />
            </button>
          ))}
        </div>

        {view !== 'activity' ? (
          <>
            <span className="topbar-divider" />
            <span className="doc-title" title={title}>
              {title}
            </span>
            <StatusDot tone={status.tone} className="doc-status-dot" title={status.label} />

            <IconButton label="修改标题" onClick={onEditTitle}>
              <EditIcon />
            </IconButton>

            <DropdownMenu
              trigger={({ toggle }) => (
                <IconButton
                  label="更多"
                  onClick={(event) => {
                    event.stopPropagation()
                    toggle()
                  }}
                >
                  <MoreIcon />
                </IconButton>
              )}
            >
              {(close) => (
                <div className="topbar-menu">
                  <button
                    type="button"
                    onClick={() => {
                      close()
                      onRename()
                    }}
                  >
                    重命名
                  </button>
                  {hasAttachments ? (
                    <button
                      type="button"
                      onClick={() => {
                        close()
                        onAttachments()
                      }}
                    >
                      显示相关附件
                    </button>
                  ) : null}
                  <div className="topbar-menu-divider" />
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      close()
                      onDelete()
                    }}
                  >
                    删除
                  </button>
                </div>
              )}
            </DropdownMenu>
          </>
        ) : null}
      </div>

      {view !== 'activity' ? (
        <div className="topbar-right">
          <button type="button" className="download-button" disabled={!canDownload} onClick={onDownload}>
            下载
          </button>
        </div>
      ) : null}
    </header>
  )
}
