import {
  AlertTriangleIcon,
  Button,
  Input,
  Modal,
} from '@local-notes/ui'
import clsx from 'clsx'
import { useId } from 'react'
import { formatBytes } from '../model/format'
import { permissionDescription } from '../model/routes'
import type { InspectResult, LinkedPermission } from '../model/types'

export type ImportMode = 'reference' | 'copy'
export type InspectState = 'idle' | 'loading' | 'done' | 'error'

export interface FolderImportDialogProps {
  path: string
  mode: ImportMode
  permission: LinkedPermission
  inspectState: InspectState
  inspectResult: InspectResult | null
  inspectError: string
  targetName: string
  formError: string
  submitting: boolean
  onModeChange: (mode: ImportMode) => void
  onPermissionChange: (permission: LinkedPermission) => void
  onInspect: () => void
  onTargetNameChange: (name: string) => void
  onConfirm: () => void
  onCancel: () => void
}

const PERMISSIONS: LinkedPermission[] = ['readonly', 'edit', 'full']

/** Modal for choosing between direct reference and copying a folder into the vault. */
export function FolderImportDialog({
  path,
  mode,
  permission,
  inspectState,
  inspectResult,
  inspectError,
  targetName,
  formError,
  submitting,
  onModeChange,
  onPermissionChange,
  onInspect,
  onTargetNameChange,
  onConfirm,
  onCancel,
}: FolderImportDialogProps) {
  const titleId = useId()
  const analysis = inspectResult?.referenceAnalysis
  const outsideCount = analysis?.outsideCount ?? analysis?.outsideReferences.length ?? 0
  const missingCount = analysis?.missingCount ?? analysis?.missingReferences.length ?? 0
  const copyBlocked = Boolean(inspectResult?.copyBlocked)
  const confirmDisabled = submitting || (mode === 'copy' && inspectState === 'done' && copyBlocked)

  return (
    <Modal
      open
      onClose={submitting ? undefined : onCancel}
      overlayClassName="folder-import-overlay"
      className="folder-import-panel"
      labelledBy={titleId}
      closeOnBackdrop={!submitting}
    >
      <header className="folder-import-head">
        <h2 id={titleId}>打开文件夹</h2>
        <p className="folder-import-selected">
          <span>已选择：</span>
          <code title={path}>{path}</code>
        </p>
      </header>

      <div className="folder-import-scroll">
        <fieldset className="folder-import-fieldset">
          <legend>处理方式</legend>
          <div className="folder-mode-grid">
            <label
              className={clsx(
                'folder-mode-card',
                mode === 'reference' && 'selected',
                copyBlocked && 'muted',
              )}
            >
              <input
                type="radio"
                name="folder-import-mode"
                value="reference"
                checked={mode === 'reference'}
                onChange={() => onModeChange('reference')}
              />
              <span className="folder-mode-title">直接引用</span>
              <span className="folder-mode-desc">不复制原文件，在左侧新增一个目录组</span>
            </label>
            <label
              className={clsx(
                'folder-mode-card',
                mode === 'copy' && 'selected',
                copyBlocked && 'blocked',
              )}
            >
              <input
                type="radio"
                name="folder-import-mode"
                value="copy"
                checked={mode === 'copy'}
                onChange={() => onModeChange('copy')}
              />
              <span className="folder-mode-title">拷贝到库中</span>
              <span className="folder-mode-desc">
                复制到 vault/{targetName.trim() || '<原文件夹名>'}/...，复制后可在库内编辑
              </span>
            </label>
          </div>
        </fieldset>

        {mode === 'reference' ? (
          <fieldset className="folder-import-fieldset">
            <legend>直接引用权限</legend>
            <div className="folder-permission-list">
              {PERMISSIONS.map((item) => (
                <label
                  key={item}
                  className={clsx('folder-permission-option', permission === item && 'selected')}
                >
                  <input
                    type="radio"
                    name="folder-import-permission"
                    value={item}
                    checked={permission === item}
                    onChange={() => onPermissionChange(item)}
                  />
                  <span className="folder-permission-text">
                    <span className="folder-permission-title">
                      {item === 'readonly'
                        ? '只读模式（默认）'
                        : item === 'edit'
                          ? '编辑模式（只能编辑）'
                          : '全部授权模式'}
                    </span>
                    <span className="folder-permission-desc">
                      {permissionDescription(item)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <div className="folder-import-target">
            <label htmlFor="folder-import-target-name">目标文件夹名称</label>
            <div className="folder-import-target-row">
              <span aria-hidden="true">vault /</span>
              <Input
                id="folder-import-target-name"
                value={targetName}
                spellCheck={false}
                disabled={submitting}
                onChange={(event) => onTargetNameChange(event.target.value)}
              />
            </div>
            <p className="folder-import-hint">
              目标目录已存在时不会覆盖，请修改名称后再试。
            </p>
          </div>
        )}

        <div className="folder-import-inspect">
          <div className="folder-import-inspect-head">
            <Button
              variant="secondary"
              disabled={inspectState === 'loading'}
              onClick={onInspect}
            >
              {inspectState === 'loading'
                ? '正在检查…'
                : inspectState === 'done'
                  ? '重新检查'
                  : '检查文件夹'}
            </Button>
            <span className="folder-import-inspect-status" role="status">
              {inspectState === 'idle'
                ? '尚未检查'
                : inspectState === 'loading'
                  ? '正在扫描文件与引用…'
                  : inspectState === 'done'
                    ? '检查完成'
                    : '检查失败'}
            </span>
          </div>

          {inspectState === 'error' ? (
            <p className="folder-import-error" role="alert">
              {inspectError || '检查文件夹失败'}
            </p>
          ) : null}

          {inspectState === 'done' && inspectResult ? (
            <div className="folder-import-result">
              <p className="folder-import-summary">
                {inspectResult.markdownCount} 个 Markdown、{inspectResult.flowCount} 个 Flow、
                {inspectResult.attachmentCount} 个附件，共 {inspectResult.totalFiles} 个文件，约{' '}
                {formatBytes(inspectResult.totalBytes)}
              </p>
              <p className="folder-import-analysis">
                附件引用：文件夹内 {analysis?.insideAttachments ?? 0} 个，文件夹外 {outsideCount}{' '}
                个，缺失 {missingCount} 个
              </p>

              {inspectResult.skipped.length > 0 ? (
                <p className="folder-import-skipped">
                  将忽略：{inspectResult.skipped.join('、')}
                </p>
              ) : null}

              {copyBlocked && inspectResult.copyBlocked ? (
                <div className="folder-import-alert danger" role="alert">
                  <AlertTriangleIcon />
                  <div>
                    <strong>不支持拷贝到库中</strong>
                    <p>{inspectResult.copyBlocked.message}</p>
                  </div>
                </div>
              ) : null}

              {inspectResult.warnings.map((warning) => (
                <div key={warning} className="folder-import-alert warning" role="status">
                  <AlertTriangleIcon />
                  <p>{warning}</p>
                </div>
              ))}

              {outsideCount > 0 ? (
                <div className="folder-import-refs">
                  <h3>位于所选文件夹之外的引用</h3>
                  <ul>
                    {analysis?.outsideReferences.slice(0, 6).map((item, index) => (
                      <li key={`${item.source}:${item.target}:${index}`}>
                        <code>{item.source}</code>
                        <span aria-hidden="true"> → </span>
                        <code>{item.target}</code>
                      </li>
                    ))}
                  </ul>
                  {outsideCount > Math.min(6, analysis?.outsideReferences.length ?? 0) ? (
                    <p className="folder-import-more">
                      另有 {outsideCount - Math.min(6, analysis?.outsideReferences.length ?? 0)} 处未显示
                    </p>
                  ) : null}
                  <p className="folder-import-hint">
                    不会自动复制文件夹外的附件，也不会自动改写 Markdown 链接。
                  </p>
                </div>
              ) : null}

              {missingCount > 0 ? (
                <div className="folder-import-refs">
                  <h3>缺失的引用</h3>
                  <ul>
                    {analysis?.missingReferences.slice(0, 6).map((item, index) => (
                      <li key={`${item.source}:${item.target}:${index}`}>
                        <code>{item.source}</code>
                        <span aria-hidden="true"> → </span>
                        <code>{item.target}</code>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {formError ? (
          <p className="folder-import-error" role="alert">
            {formError}
          </p>
        ) : null}
      </div>

      <footer className="folder-import-actions">
        <Button variant="secondary" disabled={submitting} onClick={onCancel}>
          取消
        </Button>
        <Button
          variant="primary"
          disabled={confirmDisabled}
          onClick={onConfirm}
        >
          {submitting
            ? mode === 'copy'
              ? '正在开始…'
              : '正在引用…'
            : mode === 'copy'
              ? '开始拷贝'
              : '确认引用'}
        </Button>
      </footer>
    </Modal>
  )
}
