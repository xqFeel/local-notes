import {
  AlertTriangleIcon,
  ChevronDownIcon,
  CloseIcon,
  GraphViewIcon,
  RefreshIcon,
  SearchIcon,
  Tooltip,
} from '@local-notes/ui'
import { memo, type RefObject } from 'react'
import { GraphDetailPanel } from './GraphDetailPanel'
import type {
  GraphGroup,
  GraphLayout,
  GraphNeighbor,
  GraphNode,
} from '../model'

export interface GraphHoverInfo {
  node: GraphNode
  x: number
  y: number
  groupName: string
  groupColor: string
}

export interface GraphStageProps {
  scope: 'global' | 'local'
  title: string
  subtitle: string
  containerRef: RefObject<HTMLDivElement>
  loading: boolean
  error: string
  nodeCount: number
  edgeCount: number
  truncated: boolean
  totalMatching: number
  query: string
  onQueryChange: (value: string) => void
  onSearchSubmit: () => void
  tags: Array<{ name: string; count: number }>
  tag: string
  onTagChange: (value: string) => void
  folders: string[]
  folder: string
  onFolderChange: (value: string) => void
  showUnresolved: boolean
  onToggleUnresolved: (value: boolean) => void
  layout: GraphLayout
  onLayoutChange: (value: GraphLayout) => void
  onFit: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onRetry: () => void
  onClearFilters: () => void
  filtersActive: boolean
  groups: GraphGroup[]
  selectedNode: GraphNode | null
  selectedGroup: { name: string; color: string } | null
  neighbors: GraphNeighbor[]
  onSelectNode: (node: GraphNode) => void
  onCloseDetail: () => void
  onOpenDoc: (node: GraphNode) => void
  onFocusNeighbors: (node: GraphNode) => void
  localMatchCount: number | null
}

const LAYOUT_OPTIONS: Array<{ value: GraphLayout; label: string; hint: string }> = [
  { value: 'force', label: '力导向', hint: '按引用关系自动展开布局' },
  { value: 'cluster', label: '分组', hint: '按标签/分类分组排列' },
  { value: 'radial', label: '径向', hint: '按连接度由内向外环形排列' },
]

function FitIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true">
      <path
        d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function MinusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
      <path d="M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

/** Presentational knowledge graph workspace: toolbar, canvas, overlays and inspector. */
export const GraphStage = memo(function GraphStage({
  scope,
  title,
  subtitle,
  containerRef,
  loading,
  error,
  nodeCount,
  edgeCount,
  truncated,
  totalMatching,
  query,
  onQueryChange,
  onSearchSubmit,
  tags,
  tag,
  onTagChange,
  folders,
  folder,
  onFolderChange,
  showUnresolved,
  onToggleUnresolved,
  layout,
  onLayoutChange,
  onFit,
  onZoomIn,
  onZoomOut,
  onRetry,
  onClearFilters,
  filtersActive,
  groups,
  selectedNode,
  selectedGroup,
  neighbors,
  onSelectNode,
  onCloseDetail,
  onOpenDoc,
  onFocusNeighbors,
  localMatchCount,
}: GraphStageProps) {
  const showEmpty = !loading && !error && nodeCount === 0
  const showInitialLoading = loading && nodeCount === 0
  const showInitialError = Boolean(error) && nodeCount === 0

  return (
    <div className={`graph-shell graph-shell-${scope}`}>
      <header className="graph-topbar">
        <div className="graph-topbar-main">
          <div className="graph-heading">
            <span className="graph-heading-icon" aria-hidden="true">
              <GraphViewIcon width={18} height={18} />
            </span>
            <div className="graph-heading-text">
              <h1>{title}</h1>
              <p title={subtitle}>{subtitle}</p>
            </div>
          </div>
          <div className="graph-stats" aria-live="polite">
            <span>
              <strong>{nodeCount}</strong> 个节点
            </span>
            <span>
              <strong>{edgeCount}</strong> 条连线
            </span>
            {localMatchCount !== null ? (
              <span className="graph-stat-accent">{localMatchCount} 个匹配</span>
            ) : null}
            {truncated ? (
              <span className="graph-stat-warning">
                {totalMatching > nodeCount
                  ? `仅显示前 ${nodeCount} 篇，共 ${totalMatching} 篇`
                  : '部分节点或连线已按规模上限省略'}
              </span>
            ) : null}
          </div>
        </div>

        <div className="graph-controls">
          <label className="graph-search">
            <SearchIcon width={15} height={15} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  onSearchSubmit()
                }
              }}
              placeholder={
                scope === 'global' ? '搜索标题或路径…' : '在当前关系图中查找…'
              }
              aria-label="搜索图谱节点"
            />
            {query ? (
              <button
                type="button"
                className="graph-search-clear"
                aria-label="清空搜索"
                onClick={() => onQueryChange('')}
              >
                <CloseIcon width={13} height={13} />
              </button>
            ) : null}
          </label>

          {scope === 'global' ? (
            <>
              <label className="graph-select">
                <span className="sr-only">按标签筛选</span>
                <select
                  value={tag}
                  onChange={(event) => onTagChange(event.target.value)}
                  aria-label="按标签筛选"
                >
                  <option value="">全部标签</option>
                  {tags.map((item) => (
                    <option key={item.name} value={item.name}>
                      #{item.name} ({item.count})
                    </option>
                  ))}
                </select>
                <ChevronDownIcon width={14} height={14} aria-hidden="true" />
              </label>
              <label className="graph-select">
                <span className="sr-only">按目录筛选</span>
                <select
                  value={folder}
                  onChange={(event) => onFolderChange(event.target.value)}
                  aria-label="按目录筛选"
                >
                  <option value="">全部目录</option>
                  {folders.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon width={14} height={14} aria-hidden="true" />
              </label>
            </>
          ) : null}

          <div className="graph-layout-switch" role="group" aria-label="布局方式">
            {LAYOUT_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={layout === option.value ? 'active' : undefined}
                aria-pressed={layout === option.value}
                title={option.hint}
                onClick={() => onLayoutChange(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>

          <label className="graph-toggle">
            <input
              type="checkbox"
              checked={showUnresolved}
              onChange={(event) => onToggleUnresolved(event.target.checked)}
            />
            <span>未解析</span>
          </label>

          <Tooltip content="适应画布">
            <button
              type="button"
              className="graph-icon-btn"
              aria-label="适应画布"
              onClick={onFit}
            >
              <FitIcon />
            </button>
          </Tooltip>

          {loading && nodeCount > 0 ? (
            <span className="graph-updating-chip" role="status">
              <span className="graph-spinner" aria-hidden="true" />
              更新中
            </span>
          ) : null}
        </div>
      </header>

      <div className="graph-canvas-wrap">
        <div className="graph-stage">
          <div ref={containerRef} className="graph-canvas" />

          {showInitialLoading ? (
            <div className="graph-state" role="status">
              <span className="graph-spinner graph-spinner-large" aria-hidden="true" />
              <h2>正在加载图谱</h2>
              <p>正在读取文档引用关系…</p>
            </div>
          ) : showInitialError ? (
            <div className="graph-state graph-state-error" role="alert">
              <AlertTriangleIcon width={28} height={28} aria-hidden="true" />
              <h2>图谱加载失败</h2>
              <p>{error}</p>
              <button type="button" className="graph-action graph-action-primary" onClick={onRetry}>
                <RefreshIcon width={15} height={15} />
                重新加载
              </button>
            </div>
          ) : showEmpty ? (
            <div className="graph-state">
              <span className="graph-state-icon" aria-hidden="true">
                <GraphViewIcon width={30} height={30} />
              </span>
              <h2>{filtersActive ? '没有符合条件的节点' : '暂无关系数据'}</h2>
              <p>
                {filtersActive
                  ? '调整搜索词、标签或目录筛选后再试。'
                  : '文档之间建立本地 Markdown 引用后，这里会自动生成关系图。'}
              </p>
              {filtersActive ? (
                <button type="button" className="graph-action" onClick={onClearFilters}>
                  清除筛选
                </button>
              ) : null}
            </div>
          ) : null}

          {error && nodeCount > 0 ? (
            <div className="graph-error-toast" role="alert">
              <AlertTriangleIcon width={15} height={15} aria-hidden="true" />
              <span>{error}</span>
              <button type="button" onClick={onRetry}>
                重试
              </button>
            </div>
          ) : null}

          {nodeCount > 0 && groups.length > 0 ? (
            <div className="graph-legend" aria-label="图例">
              {groups.map((group) => (
                <span key={group.name} className="graph-legend-item">
                  <span
                    className="graph-legend-dot"
                    style={{ backgroundColor: group.color }}
                    aria-hidden="true"
                  />
                  <span>{group.name}</span>
                  <span className="graph-legend-count">{group.count}</span>
                </span>
              ))}
            </div>
          ) : null}

          {nodeCount > 0 ? (
            <div className="graph-zoom-controls" role="group" aria-label="缩放控制">
              <Tooltip content="放大">
              <button
                type="button"
                className="graph-zoom-btn"
                aria-label="放大"
                onClick={onZoomIn}
              >
                <PlusIcon />
              </button>
            </Tooltip>
            <Tooltip content="缩小">
              <button
                type="button"
                className="graph-zoom-btn"
                aria-label="缩小"
                onClick={onZoomOut}
              >
                <MinusIcon />
              </button>
            </Tooltip>
              <Tooltip content="适应画布">
                <button
                  type="button"
                  className="graph-zoom-btn"
                  aria-label="适应画布"
                  onClick={onFit}
                >
                  <FitIcon />
                </button>
              </Tooltip>
            </div>
          ) : null}

          {selectedNode && selectedGroup ? (
            <GraphDetailPanel
              node={selectedNode}
              groupName={selectedGroup.name}
              groupColor={selectedGroup.color}
              neighbors={neighbors}
              onSelectNode={onSelectNode}
              onOpenDoc={onOpenDoc}
              onFocus={onFocusNeighbors}
              onClose={onCloseDetail}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
})

/** Fixed-position hover card rendered separately so pointer movement does not re-render the stage. */
export const GraphHoverCard = memo(function GraphHoverCard({
  hoverInfo,
}: {
  hoverInfo: GraphHoverInfo | null
}) {
  if (!hoverInfo) return null
  return (
    <div
      className="graph-hover-card"
      style={{ left: hoverInfo.x, top: hoverInfo.y }}
      role="tooltip"
    >
      <div className="graph-hover-title">
        <span
          className="graph-legend-dot"
          style={{ backgroundColor: hoverInfo.groupColor }}
          aria-hidden="true"
        />
        <span>{hoverInfo.node.title || '未命名文档'}</span>
      </div>
      {hoverInfo.node.path ? (
        <p className="graph-hover-path">{hoverInfo.node.path}</p>
      ) : null}
      <div className="graph-hover-meta">
        <span>{hoverInfo.groupName}</span>
        <span>{hoverInfo.node.degree} 条关系</span>
      </div>
    </div>
  )
})
