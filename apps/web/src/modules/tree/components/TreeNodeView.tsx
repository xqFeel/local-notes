import {
  ChevronDownIcon,
  DropdownMenu,
  FolderIcon,
  LockIcon,
  Tooltip,
  type DropdownMenuProps,
} from '@local-notes/ui'
import { docDisplayName } from '@local-notes/shared'
import clsx from 'clsx'
import { memo, useEffect, useRef } from 'react'
import type { DragEvent, KeyboardEvent, ReactNode } from 'react'
import type { TreeNode } from '../model/types'

export interface TreeNodeViewProps {
  node: TreeNode
  selected: boolean
  open: boolean
  renaming: boolean
  renameValue: string
  busy: boolean
  canManage?: boolean
  locked?: boolean
  directlyLocked?: boolean
  lockAction?: 'lock' | 'unlock' | null
  showVaultActions?: boolean
  dragging?: boolean
  dropTarget?: boolean
  batchMode?: boolean
  batchSelected?: boolean
  batchIndeterminate?: boolean
  children?: ReactNode
  onActivate: () => void
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void
  onDragStart: (event: DragEvent<HTMLDivElement>) => void
  onDragEnd: (event: DragEvent<HTMLDivElement>) => void
  onDragOver: (event: DragEvent<HTMLDivElement>) => void
  onDragLeave: (event: DragEvent<HTMLDivElement>) => void
  onDrop: (event: DragEvent<HTMLDivElement>) => void
  onRenameChange: (value: string) => void
  onRenameCommit: () => void
  onRenameCancel: () => void
  onStartRename: () => void
  onMoveRequest: () => void
  onReveal?: () => void
  onCopyPath?: () => void
  onExport?: () => void
  onToggleLock?: () => void
  onCreateFolder: () => void
  onAddDoc: () => void
  onAddFlow: () => void
  onDelete: () => void
  onToggleBatch?: () => void
  onToggleOpen?: () => void
  onPrefetch?: () => void
  onPrefetchEnd?: () => void
}

/** Presentational row for one file-tree entry plus its child slot. */
export const TreeNodeView = memo(function TreeNodeView({
  node,
  selected,
  open,
  renaming,
  renameValue,
  busy,
  canManage = true,
  locked = false,
  directlyLocked = false,
  lockAction = null,
  showVaultActions = false,
  dragging = false,
  dropTarget = false,
  batchMode = false,
  batchSelected = false,
  batchIndeterminate = false,
  children,
  onActivate,
  onKeyDown,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  onRenameChange,
  onRenameCommit,
  onRenameCancel,
  onStartRename,
  onMoveRequest,
  onReveal,
  onCopyPath,
  onExport,
  onToggleLock,
  onCreateFolder,
  onAddDoc,
  onAddFlow,
  onDelete,
  onToggleBatch,
  onToggleOpen,
  onPrefetch,
  onPrefetchEnd,
}: TreeNodeViewProps) {
  const isFlow = node.type === 'file' && node.fileKind === 'flow'
  const isMarkdown =
    node.type === 'file' && !isFlow && (node.fileKind === 'markdown' || node.is_markdown !== false)
  const canModify = canManage && !locked
  const canMove =
    canModify &&
    (node.type === 'dir' || (node.type === 'file' && (isFlow || node.is_markdown !== false)))
  const dragEnabled = canMove && !renaming && !batchMode
  const label = node.type === 'file' ? docDisplayName(node.name) : node.name
  const checkboxRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (checkboxRef.current) checkboxRef.current.indeterminate = batchIndeterminate
  }, [batchIndeterminate])

  return (
    <li className="tree-item" role="none">
      <div
        className={clsx(
          'tree-row',
          selected && 'selected',
          batchMode && 'batch-mode',
          batchSelected && 'batch-selected',
          locked && 'locked',
          dragging && 'dragging',
          dropTarget && 'drop-target',
          node.type === 'file' && node.is_markdown === false && !isFlow && 'muted',
        )}
        role="treeitem"
        tabIndex={renaming ? -1 : 0}
        aria-selected={node.type === 'file' ? selected : undefined}
        aria-expanded={node.type === 'dir' ? open : undefined}
        aria-current={selected ? 'page' : undefined}
        draggable={dragEnabled}
        onClick={onActivate}
        onPointerEnter={onPrefetch}
        onPointerLeave={onPrefetchEnd}
        onFocus={onPrefetch}
        onBlur={onPrefetchEnd}
        onKeyDown={onKeyDown}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {batchMode ? (
          <input
            ref={checkboxRef}
            type="checkbox"
            className="tree-checkbox"
            checked={batchSelected}
            disabled={!canManage || locked}
            aria-checked={batchIndeterminate ? 'mixed' : batchSelected}
            aria-label={`选择 ${label}`}
            onClick={(event) => event.stopPropagation()}
            onChange={() => {
              if (canModify) onToggleBatch?.()
            }}
          />
        ) : null}

        <span
          className={clsx('tree-caret', node.type === 'dir' && open && 'open')}
          onClick={(event) => {
            if (!batchMode || node.type !== 'dir') return
            event.stopPropagation()
            onToggleOpen?.()
          }}
        >
          {node.type === 'dir' ? <ChevronDownIcon /> : null}
        </span>

        {renaming ? (
          <input
            className="tree-rename"
            value={renameValue}
            disabled={busy}
            autoFocus
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => onRenameChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                onRenameCommit()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                onRenameCancel()
              }
            }}
            onBlur={onRenameCancel}
          />
        ) : (
          <>
            {node.type === 'dir' ? (
              <span className="tree-dir-icon" aria-hidden="true">
                <FolderIcon />
              </span>
            ) : null}
            {isFlow ? (
              <span className="tree-flow-icon" aria-hidden="true">
                <svg viewBox="0 0 16 16" fill="none">
                  <rect x="2" y="2.5" width="5" height="4" rx="1" stroke="currentColor" strokeWidth="1.2" />
                  <rect x="9" y="9.5" width="5" height="4" rx="1" stroke="currentColor" strokeWidth="1.2" />
                  <path d="M4.5 6.5v3.2c0 1 .8 1.8 1.8 1.8h2.7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                </svg>
              </span>
            ) : isMarkdown ? (
              <span className="tree-doc-icon" aria-hidden="true">
                <svg viewBox="0 0 16 16" fill="none">
                  <path
                    d="M4 2.5h5l3 3v8H4z"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M9 2.5v3h3M6.2 8.4h3.6M6.2 10.8h3.6"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            ) : null}
            <span className="tree-label">{label}</span>
            {locked ? (
              <Tooltip content={directlyLocked ? '已锁定' : '上级文件夹已锁定'}>
                <span className="tree-lock-icon" aria-label="已锁定">
                  <LockIcon />
                </span>
              </Tooltip>
            ) : null}
          </>
        )}

        {!renaming && canManage ? (
          <TreeNodeMenu
            canMove={canMove}
            canModify={canModify}
            canAddChildren={node.type === 'dir' && canModify}
            lockAction={lockAction}
            showVaultActions={showVaultActions}
            onStartRename={onStartRename}
            onMoveRequest={onMoveRequest}
            onReveal={onReveal}
            onCopyPath={onCopyPath}
            onExport={onExport}
            onToggleLock={onToggleLock}
            onCreateFolder={onCreateFolder}
            onAddDoc={onAddDoc}
            onAddFlow={onAddFlow}
            onDelete={onDelete}
          />
        ) : null}
      </div>

      {node.type === 'dir' && open && node.children?.length ? (
        <ul className="tree-children" role="group">
          {children}
        </ul>
      ) : null}
    </li>
  )
})

interface TreeNodeMenuProps {
  canMove: boolean
  canModify: boolean
  canAddChildren: boolean
  lockAction: 'lock' | 'unlock' | null
  showVaultActions: boolean
  onStartRename: () => void
  onMoveRequest: () => void
  onReveal?: () => void
  onCopyPath?: () => void
  onExport?: () => void
  onToggleLock?: () => void
  onCreateFolder: () => void
  onAddDoc: () => void
  onAddFlow: () => void
  onDelete: () => void
}

const trigger: DropdownMenuProps['trigger'] = ({ toggle }) => (
  <Tooltip content="更多操作">
    <button
      className="tree-more"
      type="button"
      aria-label="更多操作"
      onClick={(event) => {
        event.stopPropagation()
        toggle()
      }}
    >
      ···
    </button>
  </Tooltip>
)

function TreeNodeMenu({
  canMove,
  canModify,
  canAddChildren,
  lockAction,
  showVaultActions,
  onStartRename,
  onMoveRequest,
  onReveal,
  onCopyPath,
  onExport,
  onToggleLock,
  onCreateFolder,
  onAddDoc,
  onAddFlow,
  onDelete,
}: TreeNodeMenuProps) {
  return (
    <DropdownMenu trigger={trigger} className="tree-more-wrap">
      {(close) => (
        <div className="tree-menu" onClick={(event) => event.stopPropagation()}>
          {canModify ? (
            <button
              type="button"
              onClick={() => {
                close()
                onStartRename()
              }}
            >
              重命名
            </button>
          ) : null}
          {canMove ? (
            <button
              type="button"
              onClick={() => {
                close()
                onMoveRequest()
              }}
            >
              移动到…
            </button>
          ) : null}
          {canAddChildren ? (
            <>
              <button
                type="button"
                onClick={() => {
                  close()
                  onCreateFolder()
                }}
              >
                创建文件夹
              </button>
              <button
                type="button"
                onClick={() => {
                  close()
                  onAddDoc()
                }}
              >
                添加文档
              </button>
              <button
                type="button"
                onClick={() => {
                  close()
                  onAddFlow()
                }}
              >
                新建流程
              </button>
            </>
          ) : null}
          {onReveal ? (
            <button
              type="button"
              onClick={() => {
                close()
                onReveal()
              }}
            >
              打开所在目录
            </button>
          ) : null}
          {showVaultActions && onCopyPath ? (
            <button
              type="button"
              onClick={() => {
                close()
                onCopyPath()
              }}
            >
              复制路径
            </button>
          ) : null}
          {showVaultActions && onExport ? (
            <button
              type="button"
              onClick={() => {
                close()
                onExport()
              }}
            >
              导出
            </button>
          ) : null}
          {showVaultActions && onToggleLock && lockAction ? (
            <button
              type="button"
              onClick={() => {
                close()
                onToggleLock()
              }}
            >
              {lockAction === 'unlock' ? '解锁' : '上锁'}
            </button>
          ) : null}
          {canModify ? (
            <>
              <div className="tree-menu-divider" />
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
  )
}
