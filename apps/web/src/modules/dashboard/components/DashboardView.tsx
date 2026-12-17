import { BrandLogo, Skeleton } from '@custom-notes/ui'
import clsx from 'clsx'
import type { TreeNode } from '@/modules/tree'

export interface DashboardStats {
  documents: number
  tags: number
  links: number
  unresolved: number
  indexed_at: string | null
}

export interface DashboardTag {
  name: string
  count: number
}

export interface DashboardViewProps {
  loading: boolean
  stats: DashboardStats | null
  tags: DashboardTag[]
  recent: TreeNode[]
  onOpenDocument: (path: string) => void
  onCreateDocument: () => void
}

function formatDate(value?: number): string {
  if (!value) return ''
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value / 1_000_000))
}

function DashboardSkeleton() {
  return (
    <div className="dashboard-skeleton" role="status" aria-label="正在整理工作台…">
      <div className="stats-grid">
        {[0, 1, 2, 3].map((index) => (
          <article key={index} className="stat-card skeleton-card">
            <Skeleton width={42} height={10} radius="6px" />
            <Skeleton width={62 + (index % 2) * 10} height={28} radius="8px" />
            <Skeleton width={78} height={9} radius="5px" />
          </article>
        ))}
      </div>

      <div className="dashboard-columns">
        <section className="dashboard-panel skeleton-panel">
          <div className="panel-head">
            <div className="skeleton-title-group">
              <Skeleton width={92} height={14} radius="6px" />
              <Skeleton width={54} height={9} radius="5px" />
            </div>
          </div>
          <div className="skeleton-list">
            {[0, 1, 2, 3, 4].map((index) => (
              <div key={index} className="skeleton-row">
                <div className="skeleton-row-main">
                  <Skeleton
                    width={`${38 + ((index * 13) % 24)}%`}
                    height={13}
                    radius="6px"
                  />
                  <Skeleton
                    width={`${58 + ((index * 9) % 22)}%`}
                    height={10}
                    radius="5px"
                  />
                </div>
                <Skeleton width={58 + (index % 2) * 12} height={10} radius="5px" />
              </div>
            ))}
          </div>
        </section>

        <section className="dashboard-panel skeleton-panel">
          <div className="panel-head">
            <div className="skeleton-title-group">
              <Skeleton width={54} height={14} radius="6px" />
              <Skeleton width={38} height={9} radius="5px" />
            </div>
          </div>
          <div className="skeleton-tags">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <Skeleton
                key={index}
                width={54 + (index % 3) * 14}
                height={24}
                radius="999px"
              />
            ))}
          </div>
          <div className="skeleton-index-note">
            <Skeleton width={8} height={8} radius="50%" />
            <Skeleton width={96} height={10} radius="5px" />
          </div>
        </section>
      </div>
    </div>
  )
}

/** Presentational landing dashboard with empty state, stats, recent docs and tags. */
export function DashboardView({
  loading,
  stats,
  tags,
  recent,
  onOpenDocument,
  onCreateDocument,
}: DashboardViewProps) {
  const documentCount = stats?.documents ?? recent.length

  return (
    <section className="dashboard">
      <header className="dashboard-hero">
        <div className="hero-brand">
          <span className="hero-mark">
            <BrandLogo size={70} />
          </span>
          <div>
            <h1>知笺</h1>
            <p>本地优先的 Markdown 知识库</p>
          </div>
        </div>
        <button type="button" className="hero-action" onClick={onCreateDocument}>
          新建文档
        </button>
      </header>

      {loading ? (
        <DashboardSkeleton />
      ) : documentCount === 0 ? (
        <div className="dashboard-empty">
          <span className="empty-kicker">从这里开始</span>
          <h2>还没有文档</h2>
          <p>写下第一篇笔记，让 @ 引用和图谱把知识连起来。</p>
          <button type="button" className="empty-action" onClick={onCreateDocument}>
            新建第一篇文档
          </button>
          <div className="empty-features">
            <span>Markdown 文件优先</span>
            <span>@ 引用本地文档</span>
            <span>自动生成知识图谱</span>
          </div>
        </div>
      ) : (
        <>
          <div className="stats-grid">
            <article className="stat-card">
              <span className="stat-label">文档</span>
              <strong>{stats?.documents ?? recent.length}</strong>
              <span className="stat-note">Markdown 文件</span>
            </article>
            <article className="stat-card">
              <span className="stat-label">标签</span>
              <strong>{stats?.tags ?? 0}</strong>
              <span className="stat-note">主题分类</span>
            </article>
            <article className="stat-card">
              <span className="stat-label">关联</span>
              <strong>{stats?.links ?? 0}</strong>
              <span className="stat-note">已解析引用</span>
            </article>
            <article
              className={clsx('stat-card', (stats?.unresolved ?? 0) > 0 && 'warning')}
            >
              <span className="stat-label">待解析</span>
              <strong>{stats?.unresolved ?? 0}</strong>
              <span className="stat-note">未找到目标</span>
            </article>
          </div>

          <div className="dashboard-columns">
            <section className="dashboard-panel">
              <div className="panel-head">
                <h2>最近文档</h2>
                <span className="panel-meta">按修改时间</span>
              </div>
              {recent.length ? (
                <ul className="recent-list">
                  {recent.map((item) => (
                    <li key={item.path}>
                      <button
                        type="button"
                        className="recent-item"
                        onClick={() => onOpenDocument(item.path)}
                      >
                        <span className="recent-title">
                          {item.name.replace(/\.(md|markdown)$/i, '')}
                        </span>
                        <span className="recent-path">{item.path}</span>
                        <span className="recent-date">{formatDate(item.mtime_ns)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="panel-empty">索引中还没有文档。</p>
              )}
            </section>

            <section className="dashboard-panel">
              <div className="panel-head">
                <h2>标签</h2>
                <span className="panel-meta">{stats?.tags ?? 0} 个</span>
              </div>
              {tags.length ? (
                <div className="tag-list">
                  {tags.map((tag) => (
                    <span key={tag.name} className="tag-chip">
                      #{tag.name}
                      <small>{tag.count}</small>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="panel-empty">还没有标签。</p>
              )}

              <div className="index-note">
                <span className={clsx('index-dot', loading && 'busy')} />
                {loading ? '正在同步索引…' : '索引已就绪'}
              </div>
            </section>
          </div>
        </>
      )}
    </section>
  )
}
