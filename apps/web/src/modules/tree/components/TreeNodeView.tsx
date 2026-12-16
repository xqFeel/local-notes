import { DropdownMenu, type DropdownMenuProps } from '@custom-notes/ui'
import clsx from 'clsx'
import type { DragEvent, ReactNode } from 'react'
import type { TreeNode } from '../model/types'

export interface TreeNodeViewProps {
  node: TreeNode
  selected: boolean
  open: boolean
  renaming: boolean
  renameValue: string
  busy: boolean
  children?: ReactNode
  onActivate: () => void
  onDragStart: (event: DragEvent<HTMLDivElement>) => void
  onRenameChange: (value: string) => void
  onRenameCommit: () => void
  onRenameCancel: () => void
  onStartRename: () => void
  onCreateFolder: () => void
  onAddDoc: () => void
  onDelete: () => void
}

/** Presentational row for one file-tree entry plus its child slot. */
export function TreeNodeView({
  node,
  selected,
  open,
  renaming,
  renameValue,
  busy,
  children,
  onActivate,
  onDragStart,
  onRenameChange,
  onRenameCommit,
  onRenameCancel,
  onStartRename,
  onCreateFolder,
  onAddDoc,
  onDelete,
}: TreeNodeViewProps) {
  const dragEnabled = node.type === 'file' && node.is_markdown !== false && !renaming

  return (
    <li className="tree-item">
      <div
        className={clsx(
          'tree-row',
          selected && 'selected',
          node.type === 'file' && node.is_markdown === false && 'muted',
        )}
        draggable={dragEnabled}
        onClick={onActivate}
        onDragStart={onDragStart}
      >
        <span className="tree-caret">{node.type === 'dir' ? (open ? '▾' : '▸') : ''}</span>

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
          <span className="tree-label">{node.name}</span>
        )}

        {!renaming ? (
          <TreeNodeMenu
            onStartRename={onStartRename}
            onCreateFolder={onCreateFolder}
            onAddDoc={onAddDoc}
            onDelete={onDelete}
          />
        ) : null}
      </div>

      {node.type === 'dir' && open && node.children?.length ? (
        <ul className="tree-children">{children}</ul>
      ) : null}
    </li>
  )
}

interface TreeNodeMenuProps {
  onStartRename: () => void
  onCreateFolder: () => void
  onAddDoc: () => void
  onDelete: () => void
}

const trigger: DropdownMenuProps['trigger'] = ({ toggle }) => (
  <button
    className="tree-more"
    type="button"
    aria-label="更多操作"
    title="更多操作"
    onClick={(event) => {
      event.stopPropagation()
      toggle()
    }}
  >
    ···
  </button>
)

function TreeNodeMenu({
  onStartRename,
  onCreateFolder,
  onAddDoc,
  onDelete,
}: TreeNodeMenuProps) {
  return (
    <DropdownMenu trigger={trigger} className="tree-more-wrap">
      {(close) => (
        <div className="tree-menu" onClick={(event) => event.stopPropagation()}>
          <button
            type="button"
            onClick={() => {
              close()
              onStartRename()
            }}
          >
            重命名
          </button>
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
        </div>
      )}
    </DropdownMenu>
  )
}
