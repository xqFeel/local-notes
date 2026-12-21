import {
  ActivityViewIcon,
  BrandLogo,
  DocumentViewIcon,
  FolderIcon,
  FolderOpenIcon,
  Skeleton,
} from '@local-notes/ui'
import clsx from 'clsx'
import type { WorkspaceInspection } from '@/modules/folder-import'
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
  workspaceReady: boolean
  defaultVaultPath: string
  currentVaultPath: string
  selectedPath: string
  workspaceBusy: boolean
  inspection: WorkspaceInspection | null
  inspectionLoading: boolean
  inspectionError: string
  onOpenDocument: (path: string) => void
  onCreateDocument: () => void
  onCreateFolder: () => void
  onCreateFlow: () => void
  onPickWorkspace: () => void
  onUseDefaultWorkspace: () => void
  onSwitchWorkspace: () => void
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

function inspectionSummary(info: WorkspaceInspection): {
  tone: 'ok' | 'warn'
  text: string
  advice: boolean
} {
  const supported = info.markdown + info.flows
  if (info.empty) {
    return { tone: 'ok', text: '这是一个空文件夹，适合作为新工作区。', advice: false }
  }
  const parts: string[] = []
  if (supported > 0) {
    const bits: string[] = []
    if (info.markdown > 0) bits.push(`${info.markdown} 篇 Markdown 文档`)
    if (info.flows > 0) bits.push(`${info.flows} 个流程文件`)
    parts.push(`检测到 ${bits.join('、')}，可直接使用已有内容。`)
  } else if (info.otherFiles > 0) {
    parts.push(
      `未检测到 Markdown 文档或 .flow.json 流程文件，但包含 ${info.otherFiles} 个其他文件。`,
    )
  } else {
    parts.push(`未检测到 Markdown 文档或 .flow.json 流程文件，仅包含 ${info.folders} 个子文件夹。`)
  }
  if (supported > 0 && info.otherFiles > 0) {
    parts.push(`另有 ${info.otherFiles} 个其他文件。`)
  }
  if (info.otherFiles > 0) {
    const exts = info.otherExtensions
      .slice(0, 4)
      .map((item) => item.ext)
      .join('、')
    parts.push(
      `其他文件${exts ? `（如 ${exts}）` : ''}会保留在原目录，但不会显示在目录树中，也不会被索引或编辑。`,
    )
  }
  if (info.truncated) {
    parts.push('目录文件较多，仅统计了前 5000 个文件。')
  }
  return {
    tone: info.otherFiles > 0 || supported === 0 ? 'warn' : 'ok',
    text: parts.join(''),
    advice: info.otherFiles > 0,
  }
}

function WorkspaceSetup({
  workspaceReady,
  defaultVaultPath,
  currentVaultPath,
  selectedPath,
  workspaceBusy,
  inspection,
  inspectionLoading,
  inspectionError,
  onPickWorkspace,
  onUseDefaultWorkspace,
  onSwitchWorkspace,
  onCreateFolder,
  onCreateDocument,
  onCreateFlow,
}: Pick<
  DashboardViewProps,
  | 'workspaceReady'
  | 'defaultVaultPath'
  | 'currentVaultPath'
  | 'selectedPath'
  | 'workspaceBusy'
  | 'inspection'
  | 'inspectionLoading'
  | 'inspectionError'
  | 'onPickWorkspace'
  | 'onUseDefaultWorkspace'
  | 'onSwitchWorkspace'
  | 'onCreateFolder'
  | 'onCreateDocument'
  | 'onCreateFlow'
>) {
  const bound = workspaceReady
  const summary = inspection ? inspectionSummary(inspection) : null
  return (
    <div className="dashboard-setup">
      <header className="setup-hero">
        <span className="setup-mark" aria-hidden="true">
          <BrandLogo size={58} />
        </span>
        <span className="setup-kicker">{bound ? '工作区' : '开始之前'}</span>
        <h1>{bound ? '当前工作区为空' : '先指定一个工作区'}</h1>
        <p>
          {bound
            ? '可以切换工作区，或在这个工作区中新建目录、文档和流程。'
            : '工作区是知笺管理本地文档的目录。指定目录并确认绑定后，即可使用全部功能。'}
        </p>
      </header>

      <div className="setup-actions">
        <button
          type="button"
          className="setup-primary"
          disabled={workspaceBusy}
          onClick={onPickWorkspace}
        >
          <FolderOpenIcon />
          {workspaceBusy
            ? selectedPath
              ? '正在切换…'
              : '正在选择…'
            : bound
              ? '切换工作区'
              : selectedPath
                ? '切换工作区'
                : '指定工作区'}
        </button>
        {bound ? null : (
          <button
            type="button"
            className="setup-secondary"
            disabled={workspaceBusy || !defaultVaultPath}
            onClick={onUseDefaultWorkspace}
          >
            <FolderIcon />
            使用默认工作区
          </button>
        )}
      </div>

      {bound ? (
        <div className="setup-create-actions">
          <button
            type="button"
            className="setup-secondary"
            onClick={onCreateFolder}
          >
            <FolderIcon />
            新建目录
          </button>
          <button
            type="button"
            className="setup-primary"
            data-tour="new-doc"
            onClick={onCreateDocument}
          >
            <DocumentViewIcon />
            新建文档
          </button>
          <button
            type="button"
            className="setup-secondary"
            onClick={onCreateFlow}
          >
            <ActivityViewIcon />
            新建流程
          </button>
        </div>
      ) : null}

      <p className="setup-default-hint">
        {bound ? '当前工作区：' : '默认工作区：'}
        <code>{(bound ? currentVaultPath : defaultVaultPath) || '正在读取…'}</code>
      </p>

      {selectedPath ? (
        <section className="setup-selection" aria-live="polite">
          <div className="setup-selection-copy">
            <span className="setup-selection-label">已选择工作区</span>
            <code className="setup-selection-path">{selectedPath}</code>
            {inspectionLoading ? (
              <span className="setup-inspection">正在检查目录内容…</span>
            ) : summary ? (
              <span className={clsx('setup-inspection', `is-${summary.tone}`)}>
                {summary.text}
                {summary.advice ? (
                  <>
                    {' '}
                    <strong className="setup-inspection-advice">
                      建议优先选择已有文档或空文件夹。
                    </strong>
                  </>
                ) : null}
              </span>
            ) : inspectionError ? (
              <span className="setup-inspection is-warn">
                无法检查目录内容：{inspectionError}。仍可继续操作。
              </span>
            ) : null}
          </div>
          <button
            type="button"
            className="setup-switch"
            disabled={workspaceBusy || inspectionLoading}
            onClick={onSwitchWorkspace}
          >
            确认
          </button>
        </section>
      ) : null}
    </div>
  )
}

/** Presentational landing dashboard with workspace setup, stats, recent docs and tags. */
export function DashboardView({
  loading,
  stats,
  tags,
  recent,
  workspaceReady,
  defaultVaultPath,
  currentVaultPath,
  selectedPath,
  workspaceBusy,
  inspection,
  inspectionLoading,
  inspectionError,
  onOpenDocument,
  onCreateDocument,
  onCreateFolder,
  onCreateFlow,
  onPickWorkspace,
  onUseDefaultWorkspace,
  onSwitchWorkspace,
}: DashboardViewProps) {
  const documentCount = stats?.documents ?? recent.length

  return (
    <section className="dashboard">
      {loading ? (
        <>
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
          </header>
          <DashboardSkeleton />
        </>
      ) : documentCount === 0 ? (
        <WorkspaceSetup
          workspaceReady={workspaceReady}
          defaultVaultPath={defaultVaultPath}
          currentVaultPath={currentVaultPath}
          selectedPath={selectedPath}
          workspaceBusy={workspaceBusy}
          inspection={inspection}
          inspectionLoading={inspectionLoading}
          inspectionError={inspectionError}
          onPickWorkspace={onPickWorkspace}
          onUseDefaultWorkspace={onUseDefaultWorkspace}
          onSwitchWorkspace={onSwitchWorkspace}
          onCreateFolder={onCreateFolder}
          onCreateDocument={onCreateDocument}
          onCreateFlow={onCreateFlow}
        />
      ) : (
        <>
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
            <button
              type="button"
              className="hero-action"
              data-tour="new-doc"
              onClick={onCreateDocument}
            >
              新建文档
            </button>
          </header>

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
