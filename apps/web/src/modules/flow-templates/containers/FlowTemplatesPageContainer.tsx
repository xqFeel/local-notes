import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { confirmAction, notice } from '@/modules/feedback'
import { FlowTemplatesView } from '../components/FlowTemplatesView'
import { TemplateMetaDialog } from '../components/TemplateMetaDialog'
import type { FlowTemplate } from '../model/types'
import { useTemplateStore } from '../store/templateStore'
import '../flow-templates.css'

type MetaMode = 'create' | 'edit' | 'copy'

interface MetaDialogState {
  mode: MetaMode
  template?: FlowTemplate
  name: string
  description: string
}

/** Route container for maintaining flow templates. */
export function FlowTemplatesPageContainer() {
  const navigate = useNavigate()
  const templates = useTemplateStore((state) => state.templates)
  const loading = useTemplateStore((state) => state.loading)
  const error = useTemplateStore((state) => state.error)
  const load = useTemplateStore((state) => state.load)
  const create = useTemplateStore((state) => state.create)
  const update = useTemplateStore((state) => state.update)
  const remove = useTemplateStore((state) => state.remove)

  const [dialog, setDialog] = useState<MetaDialogState | null>(null)
  const [busy, setBusy] = useState(false)
  const [dialogError, setDialogError] = useState('')

  useEffect(() => {
    void load(true)
  }, [load])

  function openCreate() {
    setDialogError('')
    setDialog({ mode: 'create', name: '未命名模板', description: '' })
  }

  function openEditMeta(template: FlowTemplate) {
    setDialogError('')
    setDialog({
      mode: 'edit',
      template,
      name: template.name,
      description: template.description,
    })
  }

  function openCopy(template: FlowTemplate) {
    setDialogError('')
    setDialog({
      mode: 'copy',
      template,
      name: `${template.name} 副本`,
      description: template.description,
    })
  }

  async function confirmMeta(name: string, description: string) {
    const current = dialog
    if (!current || busy) return
    setBusy(true)
    setDialogError('')
    try {
      if (current.mode === 'create') {
        await create({ name, description, frames: [], nodes: [], edges: [] })
      } else if (current.mode === 'edit' && current.template) {
        await update(current.template.id, { name, description })
      } else if (current.mode === 'copy' && current.template) {
        await create({
          name,
          description,
          sequence: current.template.sequence,
          frames: structuredClone(current.template.frames),
          nodes: structuredClone(current.template.nodes),
          edges: structuredClone(current.template.edges),
        })
      }
      setDialog(null)
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : '保存模板失败')
    } finally {
      setBusy(false)
    }
  }

  async function deleteTemplate(template: FlowTemplate) {
    const confirmed = await confirmAction({
      title: '删除模板',
      message: `删除模板“${template.name}”？已经创建的 Flow 不受影响。`,
      confirmText: '删除',
      danger: true,
    })
    if (!confirmed) return
    try {
      await remove(template.id)
    } catch (err) {
      notice.error(err instanceof Error ? err.message : '删除模板失败')
    }
  }

  const dialogTitle =
    dialog?.mode === 'create'
      ? '新建模板'
      : dialog?.mode === 'copy'
        ? '复制模板'
        : '编辑模板信息'

  return (
    <>
      <FlowTemplatesView
        templates={templates}
        loading={loading}
        error={error}
        onCreate={openCreate}
        onEditMeta={openEditMeta}
        onEditContent={(template) => navigate(`/flow-templates/${encodeURIComponent(template.id)}`)}
        onDuplicate={openCopy}
        onDelete={(template) => void deleteTemplate(template)}
      />
      <TemplateMetaDialog
        open={Boolean(dialog)}
        title={dialogTitle}
        initialName={dialog?.name ?? ''}
        initialDescription={dialog?.description ?? ''}
        confirmText={dialog?.mode === 'edit' ? '保存' : '创建'}
        busy={busy}
        error={dialogError}
        onConfirm={(name, description) => void confirmMeta(name, description)}
        onCancel={() => setDialog(null)}
      />
    </>
  )
}
