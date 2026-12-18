import { Skeleton } from '@custom-notes/ui'
import clsx from 'clsx'
import type { DragEvent, ReactNode } from 'react'

export interface FileTreeViewProps {
  error: string
  loading: boolean
  hasNodes: boolean
  tree: ReactNode
  onCreateDoc: () => void
  dragging?: boolean
  rootDropActive?: boolean
  onRootDragOver?: (event: DragEvent<HTMLDivElement>) => void
  onRootDragLeave?: (event: DragEvent<HTMLDivElement>) => void
  onRootDrop?: (event: DragEvent<HTMLDivElement>) => void
}

/** Presentational tree panel: error, empty guidance and the node list slot. */
export function FileTreeView({
  error,
  loading,
  hasNodes,
  tree,
  onCreateDoc,
  dragging = false,
  rootDropActive = false,
  onRootDragOver,
  onRootDragLeave,
  onRootDrop,
}: FileTreeViewProps) {
  return (
    <div
      className={clsx('file-tree', dragging && 'is-dragging', rootDropActive && 'drop-root')}
      onDragOver={onRootDragOver}
      onDragLeave={onRootDragLeave}
      onDrop={onRootDrop}
    >
      {error ? <p className="tree-error">{error}</p> : null}

      {hasNodes ? (
        <ul className="tree-root" role="tree" aria-label="文档目录">
          {tree}
        </ul>
      ) : loading ? (
        <div className="tree-skeleton" role="status" aria-label="正在加载文件树…">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <div
              key={index}
              className="tree-skeleton-row"
              style={{ paddingLeft: `${4 + (index % 3) * 12}px` }}
            >
              <Skeleton width={12} height={12} radius="4px" />
              <Skeleton
                width={`${46 + ((index * 17) % 30)}%`}
                height={12}
                radius="6px"
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="tree-empty">
          <div className="tree-empty-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none">
              <rect
                x="6"
                y="5"
                width="20"
                height="24"
                rx="4"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <path
                d="M11 12h10M11 17h10M11 22h6"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <p className="tree-empty-title">还没有文档</p>
          <p className="tree-empty-hint">点击下方按钮，开始记录第一篇笔记。</p>
          <button type="button" className="tree-empty-action" onClick={onCreateDoc}>
            新建文档
          </button>
        </div>
      )}

      {dragging ? (
        <div className={clsx('tree-root-drop', rootDropActive && 'active')}>
          拖到这里移动到根目录
        </div>
      ) : null}
    </div>
  )
}
