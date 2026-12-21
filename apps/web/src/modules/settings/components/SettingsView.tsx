import { Button, StatusDot, type StatusTone } from '@local-notes/ui'
import { ThemeSwitcher } from './ThemeSwitcher'
import type { ThemeOption } from '../store/settingsStore'

export interface IndexStatus {
  state: string
  total: number
  processed: number
}

export type BackendStatus = 'checking' | 'ok' | 'error'

export interface SettingsViewProps {
  vaultPath: string
  theme: string
  themes: ThemeOption[]
  onThemeChange: (theme: string) => void
  backend: BackendStatus
  indexStatus: IndexStatus
  onOpenOnboarding: () => void
}

const BACKEND_LABELS: Record<BackendStatus, string> = {
  checking: '检查中',
  ok: '已连接',
  error: '未连接',
}

const BACKEND_TONES: Record<BackendStatus, StatusTone> = {
  checking: 'warning',
  ok: 'success',
  error: 'danger',
}

/** Presentational settings screen. */
export function SettingsView({
  vaultPath,
  theme,
  themes,
  onThemeChange,
  backend,
  indexStatus,
  onOpenOnboarding,
}: SettingsViewProps) {
  return (
    <section className="settings-page">
      <header className="settings-header">
        <h1>设置</h1>
      </header>
      <div className="settings-content">
        <dl className="settings-list">
          <dt>Vault</dt>
          <dd>{vaultPath || '未配置'}</dd>
          <dt>主题</dt>
          <dd className="theme-row">
            <ThemeSwitcher theme={theme} themes={themes} onChange={onThemeChange} />
          </dd>
          <dt>编辑器</dt>
          <dd>BlockSuite（AFFiNE 同源块编辑器）</dd>
          <dt>后端</dt>
          <dd className="status-row">
            <StatusDot tone={BACKEND_TONES[backend]} />
            {BACKEND_LABELS[backend]}
          </dd>
          <dt>索引</dt>
          <dd>
            {indexStatus.state === 'idle' ? '空闲' : indexStatus.state}
            {indexStatus.state !== 'idle' ? (
              <span>
                {' '}
                {indexStatus.processed}/{indexStatus.total}
              </span>
            ) : null}
          </dd>
          <dt>新手引导</dt>
          <dd>
            <Button variant="secondary" className="settings-onboarding-button" onClick={onOpenOnboarding}>
              打开新手引导
            </Button>
          </dd>
        </dl>
        <p className="placeholder">Vault 切换、索引进度详情和更多设置后续再接入。</p>
      </div>
    </section>
  )
}
