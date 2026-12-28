import { api, APP_EVENT, normalizeEntryName } from '@local-notes/shared'
import { Button, Input, Modal } from '@local-notes/ui'
import { useEffect, useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { linkedGroupsApi } from '@/modules/folder-import'
import { DEFAULT_FLOW3D_GRID } from '@/modules/flow-3d'
import { TemplatePicker } from '../components/TemplatePicker'
import { EMPTY_TEMPLATE_ID } from '../model/types'
import { useTemplateStore } from '../store/templateStore'
import '../flow-templates.css'

export interface FlowCreationDialogContainerProps {
  open: boolean
  baseDir: string
  groupId?: string
  onCancel: () => void
  onCreated: (path: string) => void
}

/** Modal for naming a new flow and choosing its starting template. */
export function FlowCreationDialogContainer({
  open,
  baseDir,
  groupId,
  onCancel,
  onCreated,
}: FlowCreationDialogContainerProps) {
  const navigate = useNavigate()
  const titleId = useId()
  const templates = useTemplateStore((state) => state.templates)
  const loading = useTemplateStore((state) => state.loading)
  const error = useTemplateStore((state) => state.error)
  const loadTemplates = useTemplateStore((state) => state.load)

  const [name, setName] = useState('未命名流程')
  const [dimension, setDimension] = useState<'2d' | '3d'>('2d')
  const [selectedId, setSelectedId] = useState(EMPTY_TEMPLATE_ID)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    if (!open) return
    setName('未命名流程')
    setDimension('2d')
    setSelectedId(EMPTY_TEMPLATE_ID)
    setFormError('')
    setBusy(false)
    void loadTemplates()
  }, [open, loadTemplates])

  async function confirm() {
    if (busy) return
    const normalized = normalizeEntryName(name, 'flow')
    if (normalized.error) {
      setFormError(normalized.error)
      return
    }
    const is3d = dimension === '3d'
    const template =
      is3d || selectedId === EMPTY_TEMPLATE_ID
        ? undefined
        : templates.find((item) => item.id === selectedId)
    const path = baseDir ? `${baseDir}/${normalized.name}` : normalized.name
    const now = new Date().toISOString()
    const flow = is3d
      ? {
          kind: 'local-notes.flow',
          schemaVersion: 1,
          updatedAt: now,
          sequence: 0,
          dimension: '3d',
          grid: {
            unit: DEFAULT_FLOW3D_GRID.unit,
            max: [...DEFAULT_FLOW3D_GRID.max],
          },
          frames: [],
          nodes: [],
          edges: [],
        }
      : {
          kind: 'local-notes.flow',
          schemaVersion: 1,
          updatedAt: now,
          sequence: template?.sequence ?? 0,
          frames: template ? structuredClone(template.frames) : [],
          nodes: template ? structuredClone(template.nodes) : [],
          edges: template ? structuredClone(template.edges) : [],
        }
    setBusy(true)
    setFormError('')
    try {
      if (groupId) {
        const response = await linkedGroupsApi.createFlow(groupId, path, flow)
        onCreated(response.path)
        return
      }
      const response = await api.post<{ path: string }>('/flows', { path, flow })
      window.dispatchEvent(new CustomEvent(APP_EVENT.treeRefresh))
      onCreated(response.path)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '新建流程失败')
      setBusy(false)
    }
  }

  function openTemplateManager() {
    onCancel()
    navigate('/flow-templates')
  }

  return (
    <Modal
      open={open}
      onClose={onCancel}
      overlayClassName="flow-create-overlay"
      className="flow-create-panel"
      labelledBy={titleId}
      closeOnBackdrop
    >
      <div className="flow-create-head">
        <h2 id={titleId}>新建流程</h2>
        <button type="button" className="flow-create-link" onClick={openTemplateManager}>
          管理模板
        </button>
      </div>

      <div className="flow-create-dimension" role="group" aria-label="流程维度">
        <button
          type="button"
          className={dimension === '2d' ? 'active' : undefined}
          aria-pressed={dimension === '2d'}
          onClick={() => setDimension('2d')}
        >
          2D 流程
        </button>
        <button
          type="button"
          className={dimension === '3d' ? 'active' : undefined}
          aria-pressed={dimension === '3d'}
          onClick={() => setDimension('3d')}
        >
          3D 流程
        </button>
      </div>

      <div className="flow-create-fields">
        <label className="flow-create-field">
          <span>流程名称</span>
          <Input
            value={name}
            autoFocus
            spellCheck={false}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void confirm()
              }
            }}
          />
        </label>
        <div className="flow-create-target">
          创建位置：<code>{baseDir || 'Vault 根目录'}</code>
        </div>
      </div>

      {dimension === '3d' ? (
        <p className="flow-create-3d-hint">3D 流程将从空场景开始，不使用 2D 流程模板。</p>
      ) : (
        <>
          <div className="flow-create-label">选择起始模板</div>
          <TemplatePicker
            templates={templates}
            selectedId={selectedId}
            loading={loading}
            error={error}
            onSelect={setSelectedId}
          />
        </>
      )}

      {formError ? <p className="flow-create-error">{formError}</p> : null}

      <div className="flow-create-actions">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          取消
        </Button>
        <Button variant="primary" onClick={() => void confirm()} disabled={busy}>
          {busy ? '创建中…' : '创建'}
        </Button>
      </div>
    </Modal>
  )
}
