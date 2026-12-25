import {
  ChevronDownIcon,
  DropdownMenu,
  FolderIcon,
  RefreshIcon,
  Tooltip,
} from '@local-notes/ui'
import clsx from 'clsx'
import type { KeyboardEvent, ReactNode } from 'react'
import {
  permissionLabel,
  StartEllipsis,
  type LinkedGroup,
  type LinkedGroupTreeState,
} from '@/modules/folder-import'

export interface LinkedGroupViewProps {
  group: LinkedGroup
  tree: LinkedGroupTreeState
  open: boolean
  dropActive: boolean
  active: boolean
  children?: ReactNode
  onToggle: () => void
  onCopyPath: () => void
  onReveal: () => void
  onRefresh: () => void
  onEditPermission: () => void
  onRemove: () => void
  onCreateFolder?: () => void
  onAddDoc?: () => void
  onAddFlow?: () => void
  onDragOver: (event: React.DragEvent<HTMLDivElement>) => void
  onDragLeave: (event: React.DragEvent<HTMLDivElement>) => void
  onDrop: (event: React.DragEvent<HTMLDivElement>) => void
}

/** Presentational header + child slot for one directly referenced folder group. */
export function LinkedGroupView({
  group,
  tree,
  open,
  dropActive,
  active,
  children,
  onToggle,
  onCopyPath,
  onReveal,
  onRefresh,
  onEditPermission,
  onRemove,
  onCreateFolder,
  onAddDoc,
  onAddFlow,
  onDragOver,
  onDragLeave,
  onDrop,
}: LinkedGroupViewProps) {
  const permission = group.permission
  const status = tree.status ?? group.status ?? 'ok'
  const statusProblem = status !== 'ok'
  const loading = tree.loading
  const hasChildren =
    status === 'ok' &&
    (Array.isArray(children) ? children.length > 0 : Boolean(children))

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onToggle()
    }
  }

  const menuTrigger: DropdownMenuPropsTrigger = ({ toggle }) => (
    <Tooltip content="引用组操作">
      <button
        type="button"
        className="linked-group-action"
        aria-label="引用组操作"
        onClick={(event) => {
          event.stopPropagation()
          toggle()
        }}
      >
        ···
      </button>
    </Tooltip>
  )

  return (
    <li className="tree-item linked-group-item" role="none">
      <div
        className={clsx(
          'tree-row linked-group-header',
          active && 'active-group',
          dropActive && 'drop-target',
          statusProblem && 'is-broken',
        )}
        role="treeitem"
        tabIndex={0}
        aria-expanded={open}
        aria-label={`${group.path}，${permissionLabel(permission)}`}
        title={group.path}
        onClick={onToggle}
        onKeyDown={handleKeyDown}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <span className={clsx('tree-caret', open && 'open')} aria-hidden="true">
          <ChevronDownIcon />
        </span>
        <span className="tree-dir-icon linked-group-folder" aria-hidden="true">
          <FolderIcon />
        </span>
        <StartEllipsis text={group.path} className="linked-group-path" />
        <span className={`linked-permission-badge is-${permission}`}>
          {permissionLabel(permission)}
        </span>
        <span
          className="linked-group-actions"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Tooltip content={loading ? '正在刷新引用组' : '刷新引用组'}>
            <button
              type="button"
              className={clsx('linked-group-action', loading && 'is-loading')}
              aria-label={loading ? '正在刷新引用组' : '刷新引用组'}
              disabled={loading}
              onClick={onRefresh}
            >
              <RefreshIcon />
            </button>
          </Tooltip>
          <DropdownMenu trigger={menuTrigger} align="end">
            {(close) => (
              <div className="tree-menu" onClick={(event) => event.stopPropagation()}>
                {group.permission === 'full' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        close()
                        onCreateFolder?.()
                      }}
                    >
                      新建目录
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        close()
                        onAddFlow?.()
                      }}
                    >
                      新建流程
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        close()
                        onAddDoc?.()
                      }}
                    >
                      新建文档
                    </button>
                    <div className="tree-menu-divider" />
                  </>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    close()
                    onCopyPath()
                  }}
                >
                  复制完整路径
                </button>
                <button
                  type="button"
                  onClick={() => {
                    close()
                    onReveal()
                  }}
                >
                  打开所在目录
                </button>
                <div className="tree-menu-divider" />
                <button
                  type="button"
                  onClick={() => {
                    close()
                    onEditPermission()
                  }}
                >
                  修改权限…
                </button>
                <div className="tree-menu-divider" />
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    close()
                    onRemove()
                  }}
                >
                  移除组
                </button>
              </div>
            )}
          </DropdownMenu>
        </span>
      </div>

      {open ? (
        <>
          {statusProblem ? (
            <p className="linked-group-hint is-error" role="status">
              {status === 'missing'
                ? '引用组路径不存在或已被移动，可刷新重试或移除引用。'
                : '引用组路径无法读取，请检查权限后刷新重试。'}
            </p>
          ) : tree.error ? (
            <p className="linked-group-hint is-error" role="status">
              刷新失败，已保留上次内容。
            </p>
          ) : null}
          {!statusProblem && tree.nodes.length === 0 && !loading ? (
            <p className="linked-group-hint">空文件夹</p>
          ) : null}
          {!statusProblem && hasChildren ? (
            <ul className="tree-children linked-group-children" role="group">
              {children}
            </ul>
          ) : null}
        </>
      ) : null}
    </li>
  )
}

type DropdownMenuPropsTrigger = Parameters<typeof DropdownMenu>[0]['trigger']
