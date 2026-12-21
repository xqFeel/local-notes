import {
  CodeViewIcon,
  DocumentViewIcon,
  DropdownMenu,
  EditIcon,
  GraphViewIcon,
  IconButton,
  MoreIcon,
  StatusDot,
  Tooltip,
  type StatusTone,
} from '@local-notes/ui'
import clsx from 'clsx'

export type ViewMode = 'document' | 'source' | 'graph'

export interface DocumentTopbarProps {
  view: ViewMode
  title: string
  dirty?: boolean
  saving?: boolean
  conflict?: boolean
  hasSaved?: boolean
  hasAttachments?: boolean
  canEditName?: boolean
  canRename?: boolean
  canDelete?: boolean
  showGraph?: boolean
  onChangeView: (view: ViewMode) => void
  onEditName: () => void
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
    hasAttachments = false,
    canEditName = true,
    canRename = true,
    canDelete = true,
    showGraph = true,
    onChangeView,
    onEditName,
    onRename,
    onAttachments,
    onDelete,
  } = props
  const status = statusOf(props)
  const viewButtons = showGraph
    ? VIEW_BUTTONS
    : VIEW_BUTTONS.filter((item) => item.value !== 'graph')
  const hasMoreActions = canRename || hasAttachments || canDelete

  return (
    <header className="doc-topbar">
      <div className="topbar-left">
        <div className="view-switch" role="tablist" aria-label="视图">
          {viewButtons.map(({ value, title: label, Icon }) => (
            <Tooltip key={value} content={label}>
              <button
                type="button"
                aria-label={label}
                className={clsx(view === value && 'active')}
                onClick={() => onChangeView(value)}
              >
                <Icon />
              </button>
            </Tooltip>
          ))}
        </div>

        <span className="topbar-divider" />
        <span className="doc-title" title={title}>
          {title}
        </span>
        <StatusDot tone={status.tone} className="doc-status-dot" title={status.label} />

        {canEditName ? (
          <IconButton label="修改文件名" onClick={onEditName}>
            <EditIcon />
          </IconButton>
        ) : null}

        {hasMoreActions ? (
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
                {canRename ? (
                  <button
                    type="button"
                    onClick={() => {
                      close()
                      onRename()
                    }}
                  >
                    重命名
                  </button>
                ) : null}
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
                {canDelete ? (
                  <>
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
                  </>
                ) : null}
              </div>
            )}
          </DropdownMenu>
        ) : null}
      </div>
    </header>
  )
}
