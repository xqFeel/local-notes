import { api, APP_EVENT, normalizeEntryName } from '@local-notes/shared'
import { Button, Input, Modal } from '@local-notes/ui'
import { useEffect, useId, useState } from 'react'
import { linkedGroupsApi } from '@/modules/folder-import'

export interface FlowCreationDialogProps {
  open: boolean
  baseDir: string
  groupId?: string
  onCancel: () => void
  onCreated: (path: string) => void
}

/** Modal for naming a new empty flow file. */
export function FlowCreationDialog({
  open,
  baseDir,
  groupId,
  onCancel,
  onCreated,
}: FlowCreationDialogProps) {
  const titleId = useId()
  const [name, setName] = useState('未命名流程')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    if (!open) return
    setName('未命名流程')
    setFormError('')
    setBusy(false)
  }, [open])

  async function confirm() {
    if (busy) return
    const normalized = normalizeEntryName(name, 'flow')
    if (normalized.error) {
      setFormError(normalized.error)
      return
    }
    const path = baseDir ? `${baseDir}/${normalized.name}` : normalized.name
    const flow = {
      kind: 'local-notes.flow',
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      sequence: 0,
      frames: [],
      nodes: [],
      edges: [],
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
