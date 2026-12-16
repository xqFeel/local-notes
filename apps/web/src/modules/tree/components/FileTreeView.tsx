import type { ReactNode } from 'react'

export interface FileTreeViewProps {
  error: string
  loading: boolean
  hasNodes: boolean
  tree: ReactNode
  onCreateDoc: () => void
}

/** Presentational tree panel: error, empty guidance and the node list slot. */
export function FileTreeView({ error, loading, hasNodes, tree, onCreateDoc }: FileTreeViewProps) {
  return (
    <div className="file-tree">
      {error ? <p className="tree-error">{error}</p> : null}

      {hasNodes ? (
        <ul className="tree-root">{tree}</ul>
      ) : !loading ? (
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
      ) : null}
    </div>
  )
}
