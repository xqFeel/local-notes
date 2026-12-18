import { Button, Modal } from '@local-notes/ui'
import clsx from 'clsx'
import { useEffect, useId, useState } from 'react'
import {
  permissionDescription,
  type LinkedGroup,
  type LinkedPermission,
} from '@/modules/folder-import'

export interface PermissionDialogProps {
  group: LinkedGroup | null
  busy?: boolean
  error?: string
  onCancel: () => void
  onConfirm: (permission: LinkedPermission) => void
}

const OPTIONS: LinkedPermission[] = ['readonly', 'edit', 'full']
const LABELS: Record<LinkedPermission, string> = {
  readonly: '只读模式',
  edit: '编辑模式（只能编辑）',
  full: '全部授权模式',
}

export function PermissionDialog({
  group,
  busy = false,
  error = '',
  onCancel,
  onConfirm,
}: PermissionDialogProps) {
  const titleId = useId()
  const [selected, setSelected] = useState<LinkedPermission>('readonly')

  useEffect(() => {
    if (!group) return
    setSelected(group.permission)
  }, [group])

  return (
    <Modal
      open={Boolean(group)}
      onClose={busy ? undefined : onCancel}
      overlayClassName="permission-dialog-overlay"
      className="permission-dialog-panel"
      labelledBy={titleId}
      closeOnBackdrop={!busy}
    >
      <h2 id={titleId}>修改引用组权限</h2>
      {group ? (
        <p className="permission-dialog-path" title={group.path}>
          {group.path}
        </p>
      ) : null}
      <fieldset className="permission-dialog-options">
        <legend className="sr-only">引用组权限</legend>
        {OPTIONS.map((option) => (
          <label
            key={option}
            className={clsx('permission-dialog-option', selected === option && 'selected')}
          >
            <input
              type="radio"
              name="linked-group-permission"
              value={option}
              checked={selected === option}
              disabled={busy}
              onChange={() => setSelected(option)}
            />
            <span>
              <span className="permission-dialog-option-title">{LABELS[option]}</span>
              <span className="permission-dialog-option-desc">
                {permissionDescription(option)}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {error ? (
        <p className="permission-dialog-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="permission-dialog-actions">
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          取消
        </Button>
        <Button
          variant="primary"
          disabled={busy || !group || selected === group.permission}
          onClick={() => onConfirm(selected)}
        >
          {busy ? '保存中…' : '保存权限'}
        </Button>
      </div>
    </Modal>
  )
}
