import { CloseIcon, OpenDocIcon, Tooltip } from '@local-notes/ui'
import { memo, useEffect, useState } from 'react'
import type { GraphNeighbor, GraphNode } from '../model'

export interface GraphDetailPanelProps {
  node: GraphNode
  groupName: string
  groupColor: string
  neighbors: GraphNeighbor[]
  onSelectNode: (node: GraphNode) => void
  onOpenDoc: (node: GraphNode) => void
  onFocus: (node: GraphNode) => void
  onClose: () => void
}

const INITIAL_NEIGHBOR_LIMIT = 60

/** Right-side inspector for the selected graph node and its direct references. */
export const GraphDetailPanel = memo(function GraphDetailPanel({
  node,
  groupName,
  groupColor,
  neighbors,
  onSelectNode,
  onOpenDoc,
  onFocus,
  onClose,
}: GraphDetailPanelProps) {
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    setExpanded(false)
  }, [node.id])
  const isDoc = node.kind === 'doc' && Boolean(node.path)
  const outgoing = neighbors.filter((item) => item.direction === 'out').length
  const incoming = neighbors.length - outgoing
  const visibleNeighbors = expanded
    ? neighbors
    : neighbors.slice(0, INITIAL_NEIGHBOR_LIMIT)
  const hiddenCount = neighbors.length - visibleNeighbors.length

  return (
    <aside className="graph-detail" aria-label="节点详情">
      <header className="graph-detail-head">
        <span
          className="graph-detail-dot"
          style={{ backgroundColor: groupColor }}
          aria-hidden="true"
        />
        <div className="graph-detail-heading">
          <h2 title={node.title}>{node.title || '未命名文档'}</h2>
          <p className="graph-detail-group">{groupName}</p>
        </div>
        <Tooltip content="关闭详情">
          <button
            type="button"
            className="graph-icon-btn graph-detail-close"
            aria-label="关闭详情"
            onClick={onClose}
          >
            <CloseIcon width={16} height={16} />
          </button>
        </Tooltip>
      </header>

      {node.path ? (
        <p className="graph-detail-path" title={node.path}>
          {node.path}
        </p>
      ) : (
        <p className="graph-detail-path graph-detail-unresolved">
          未解析的引用目标：{node.title}
        </p>
      )}

      {node.tags.length > 0 ? (
        <div className="graph-detail-tags" aria-label="标签">
          {node.tags.map((tag) => (
            <span key={tag} className="graph-tag">
              #{tag}
            </span>
          ))}
        </div>
      ) : null}

      <div className="graph-detail-stats">
        <span>
          <strong>{neighbors.length}</strong> 个直接关联
        </span>
        <span>
          <strong>{outgoing}</strong> 引用 / <strong>{incoming}</strong> 被引用
        </span>
      </div>

      <div className="graph-detail-actions">
        {isDoc ? (
          <button
            type="button"
            className="graph-action graph-action-primary"
            onClick={() => onOpenDoc(node)}
          >
            <OpenDocIcon width={15} height={15} />
            打开文档
          </button>
        ) : null}
        <button
          type="button"
          className="graph-action"
          onClick={() => onFocus(node)}
          disabled={neighbors.length === 0}
        >
          在图中聚焦
        </button>
      </div>

      <div className="graph-detail-section">
        <div className="graph-detail-section-head">
          <h3>关联文档</h3>
          <span>{neighbors.length}</span>
        </div>
        {neighbors.length === 0 ? (
          <p className="graph-detail-empty">这个节点还没有已解析的引用关系。</p>
        ) : (
          <ul className="graph-neighbor-list">
            {visibleNeighbors.map((item) => (
              <li key={`${item.direction}:${item.node.id}`}>
                <button
                  type="button"
                  className="graph-neighbor"
                  onClick={() => onSelectNode(item.node)}
                  title={item.node.path || item.node.title}
                >
                  <span
                    className={`graph-neighbor-dir is-${item.direction}`}
                    aria-label={item.direction === 'out' ? '引用' : '被引用'}
                    title={item.direction === 'out' ? '本文引用' : '被本文引用'}
                  >
                    {item.direction === 'out' ? '→' : '←'}
                  </span>
                  <span className="graph-neighbor-main">
                    <span className="graph-neighbor-title">{item.node.title}</span>
                    {item.node.path ? (
                      <span className="graph-neighbor-path">{item.node.path}</span>
                    ) : (
                      <span className="graph-neighbor-path">未解析引用</span>
                    )}
                  </span>
                  {item.weight > 1 ? (
                    <span className="graph-neighbor-weight" title={`${item.weight} 条引用`}>
                      ×{item.weight}
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
            {hiddenCount > 0 ? (
              <li className="graph-neighbor-more-item">
                <button
                  type="button"
                  className="graph-neighbor-more"
                  onClick={() => setExpanded(true)}
                >
                  显示其余 {hiddenCount} 条
                </button>
              </li>
            ) : null}
          </ul>
        )}
      </div>
    </aside>
  )
})
