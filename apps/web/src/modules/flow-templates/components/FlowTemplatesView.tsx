import { Button, Skeleton } from '@custom-notes/ui'
import type { FlowTemplate } from '../model/types'

export interface FlowTemplatesViewProps {
  templates: FlowTemplate[]
  loading: boolean
  error: string
  onCreate: () => void
  onEditMeta: (template: FlowTemplate) => void
  onEditContent: (template: FlowTemplate) => void
  onDuplicate: (template: FlowTemplate) => void
  onDelete: (template: FlowTemplate) => void
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString()
}

/** Presentational template manager page. */
export function FlowTemplatesView({
  templates,
  loading,
  error,
  onCreate,
  onEditMeta,
  onEditContent,
  onDuplicate,
  onDelete,
}: FlowTemplatesViewProps) {
  return (
    <section className="flow-templates-page">
      <header className="doc-topbar">
        <div className="topbar-left">
          <h1 className="flow-templates-title">流程模板</h1>
        </div>
        <div className="flow-topbar-actions">
          <Button variant="primary" className="flow-template-create" onClick={onCreate}>
            新建模板
          </Button>
        </div>
      </header>

      <div className="flow-templates-content">
        {error ? <p className="flow-templates-error">{error}</p> : null}

        {loading && !templates.length ? (
          <div className="flow-templates-grid" aria-label="正在加载模板…">
            {[0, 1, 2].map((index) => (
              <div key={index} className="flow-template-item">
                <Skeleton width="45%" height={16} radius="6px" />
                <Skeleton width="90%" height={12} radius="6px" />
                <Skeleton width="70%" height={12} radius="6px" />
              </div>
            ))}
          </div>
        ) : !templates.length ? (
          <div className="flow-templates-empty">
            <p>还没有流程模板。</p>
            <Button variant="primary" onClick={onCreate}>
              新建模板
            </Button>
          </div>
        ) : (
          <div className="flow-templates-grid">
            {templates.map((template) => (
              <article key={template.id} className="flow-template-item">
                <header className="flow-template-item-head">
                  <h2>{template.name}</h2>
                  <span className="flow-template-date">{formatDate(template.updatedAt)}</span>
                </header>
                <p className="flow-template-desc">
                  {template.description || '暂无描述'}
                </p>
                <div className="flow-template-stats">
                  <span>{template.frames.length} 个 Frame</span>
                  <span>{template.nodes.length} 个节点</span>
                  <span>{template.edges.length} 条连线</span>
                </div>
                <footer className="flow-template-actions">
                  <button type="button" onClick={() => onEditContent(template)}>
                    编辑内容
                  </button>
                  <button type="button" onClick={() => onEditMeta(template)}>
                    编辑信息
                  </button>
                  <button type="button" onClick={() => onDuplicate(template)}>
                    复制
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => onDelete(template)}
                  >
                    删除
                  </button>
                </footer>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
