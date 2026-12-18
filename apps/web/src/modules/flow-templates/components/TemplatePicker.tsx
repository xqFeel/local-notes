import clsx from 'clsx'
import type { FlowTemplate } from '../model/types'
import { EMPTY_TEMPLATE_ID } from '../model/types'

export interface TemplatePickerProps {
  templates: FlowTemplate[]
  selectedId: string
  loading?: boolean
  error?: string
  onSelect: (id: string) => void
}

function countLabel(template: FlowTemplate): string {
  return `${template.frames.length} 个 Frame · ${template.nodes.length} 个节点 · ${template.edges.length} 条连线`
}

/** Card-style picker for choosing an empty flow or one of the saved templates. */
export function TemplatePicker({
  templates,
  selectedId,
  loading = false,
  error = '',
  onSelect,
}: TemplatePickerProps) {
  return (
    <div className="template-picker">
      {error ? <p className="template-picker-error">{error}</p> : null}
      {loading && !templates.length ? (
        <p className="template-picker-loading">正在加载模板…</p>
      ) : null}
      <div className="template-grid" role="listbox" aria-label="选择起始模板">
        <button
          type="button"
          role="option"
          aria-selected={selectedId === EMPTY_TEMPLATE_ID}
          className={clsx('template-card', 'template-card-empty', selectedId === EMPTY_TEMPLATE_ID && 'selected')}
          onClick={() => onSelect(EMPTY_TEMPLATE_ID)}
        >
          <span className="template-card-badge">空模板</span>
          <strong className="template-card-title">空模板</strong>
          <span className="template-card-desc">从空白画布开始，不包含 Frame、节点和连线。</span>
          <span className="template-card-meta">0 个 Frame · 0 个节点 · 0 条连线</span>
        </button>

        {templates.map((template) => (
          <button
            key={template.id}
            type="button"
            role="option"
            aria-selected={selectedId === template.id}
            className={clsx('template-card', selectedId === template.id && 'selected')}
            onClick={() => onSelect(template.id)}
          >
            <span className="template-card-badge">{template.frames.length} Frame</span>
            <strong className="template-card-title">{template.name}</strong>
            <span className="template-card-desc">{template.description || '暂无描述'}</span>
            <span className="template-card-meta">{countLabel(template)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
