import {
  BrandLogo,
  Button,
  CloseIcon,
  DatabaseIcon,
  HelpIcon,
  IconButton,
  InfoIcon,
  Kbd,
  KeyboardIcon,
  PaletteIcon,
  SettingsIcon,
  StatusDot,
  WrenchIcon,
  type StatusTone,
} from '@local-notes/ui'
import {
  DOC_CONTENT_CACHE_LIMITS,
  DOCUMENT_SHORTCUT_GROUPS,
  FLOW_SHORTCUT_GROUPS,
  docContentCacheBytesLimit,
  type DocContentCacheStats,
  type ShortcutGroup,
} from '@local-notes/shared'
import clsx from 'clsx'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ComponentType,
  type KeyboardEvent as ReactKeyboardEvent,
  type SVGProps,
} from 'react'
import { ThemeSwitcher } from './ThemeSwitcher'
import type {
  FontSettings,
  ThemeOption,
} from '../store/settingsStore'

export type BackendStatus = 'checking' | 'ok' | 'error'

export interface SettingsViewProps extends FontSettings {
  vaultPath: string
  theme: string
  themes: ThemeOption[]
  customThemeColor: string
  autosave: boolean
  autosaveDebounceMs: number
  backend: BackendStatus
  serverVersion: string
  workspaceSwitching: boolean
  recentCount: number
  hasTreeRoute: boolean
  cacheStats: DocContentCacheStats
  docCacheMaxAgeMs: number
  docCacheMaxEntries: number
  dirty: boolean
  saving: boolean
  onClose: () => void
  onSave: () => void
  onThemeChange: (theme: string) => void
  onCustomThemeColorChange: (color: string) => void
  onFontsChange: (patch: Partial<FontSettings>) => void
  onAutosaveChange: (enabled: boolean) => void
  onAutosaveDebounceChange: (ms: number) => void
  onCacheConfigChange: (patch: {
    docCacheMaxAgeMs?: number
    docCacheMaxEntries?: number
  }) => void
  onChangeWorkspace: () => void
  onCopyVaultPath: () => void
  onClearRecentDocs: () => void
  onClearTreeRoute: () => void
  onOpenOnboarding: () => void
}

type SettingsTab = 'general' | 'theme' | 'tools' | 'cache' | 'shortcuts' | 'about'
type ShortcutScope = 'document' | 'flow'
type IconComponent = ComponentType<SVGProps<SVGSVGElement>>

const TABS: Array<{
  id: SettingsTab
  label: string
  description: string
  Icon: IconComponent
}> = [
  {
    id: 'general',
    label: '基础配置',
    description: '项目路径、自动保存与引导',
    Icon: SettingsIcon,
  },
  {
    id: 'theme',
    label: '主题配置',
    description: '整体配色与字体大小',
    Icon: PaletteIcon,
  },
  {
    id: 'tools',
    label: '工具配置',
    description: '后续工具项将在这里接入',
    Icon: WrenchIcon,
  },
  {
    id: 'cache',
    label: '缓存',
    description: '本地记录与文档内容缓存',
    Icon: DatabaseIcon,
  },
  {
    id: 'shortcuts',
    label: '快捷键',
    description: '当前实际绑定的快捷键',
    Icon: KeyboardIcon,
  },
  {
    id: 'about',
    label: '关于',
    description: '版本与运行环境',
    Icon: InfoIcon,
  },
]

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

const CACHE_PRESETS = [
  {
    id: 'low',
    name: '省内存',
    hint: '4–8 GB 内存',
    maxAgeMs: 10_000,
    maxEntries: 12,
  },
  {
    id: 'balanced',
    name: '均衡',
    hint: '8–16 GB 内存',
    maxAgeMs: 15_000,
    maxEntries: 24,
  },
  {
    id: 'high',
    name: '高性能',
    hint: '16 GB 以上',
    maxAgeMs: 60_000,
    maxEntries: 64,
  },
]

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1).replace(/\.0$/, '')} 秒`
}

function SliderRow({
  label,
  description,
  value,
  min,
  max,
  step,
  format,
  disabled,
  onChange,
}: {
  label: string
  description?: string
  value: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const lastEmittedRef = useRef(value)
  const displayRef = useRef(value)
  const [target, setTarget] = useState(value)
  const [display, setDisplay] = useState(value)

  function clampValue(raw: number): number {
    const steps = Math.round((raw - min) / step)
    const clamped = Math.min(max, Math.max(min, min + steps * step))
    return Number(clamped.toFixed(4))
  }

  useEffect(() => {
    if (value !== lastEmittedRef.current) {
      lastEmittedRef.current = value
      setTarget(value)
    }
  }, [value])

  useEffect(() => {
    let raf = 0
    const tick = () => {
      const diff = target - displayRef.current
      if (Math.abs(diff) <= step * 0.01) {
        displayRef.current = target
        setDisplay(target)
        return
      }
      const next = displayRef.current + diff * 0.24
      displayRef.current = next
      setDisplay(next)
      raf = window.requestAnimationFrame(tick)
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [target, step])

  function commitValue(raw: number) {
    if (disabled) return
    const next = clampValue(raw)
    if (next === lastEmittedRef.current) return
    lastEmittedRef.current = next
    setTarget(next)
    onChange(next)
  }

  function valueFromClientX(clientX: number): number {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect) return target
    const usable = Math.max(1, rect.width - 16)
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left - 8) / usable))
    return min + ratio * (max - min)
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (disabled) return
    let raw: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') raw = target + step
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') raw = target - step
    else if (event.key === 'PageUp') raw = target + step * 5
    else if (event.key === 'PageDown') raw = target - step * 5
    else if (event.key === 'Home') raw = min
    else if (event.key === 'End') raw = max
    if (raw === null) return
    event.preventDefault()
    commitValue(raw)
  }

  const displayClamped = Math.min(max, Math.max(min, display))
  const percent = Math.min(100, Math.max(0, ((displayClamped - min) / (max - min)) * 100))
  const shownValue = clampValue(displayClamped)
  const ratio = percent / 100

  return (
    <div className={clsx('settings-slider-row', disabled && 'is-disabled')}>
      <div className="settings-slider-head">
        <div>
          <div className="settings-row-title">{label}</div>
          {description ? <div className="settings-row-desc">{description}</div> : null}
        </div>
        <output className="settings-slider-value">{format(shownValue)}</output>
      </div>
      <div
        ref={wrapRef}
        className="settings-slider-wrap"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={target}
        aria-valuetext={format(target)}
        aria-disabled={disabled || undefined}
        style={{ '--fill': `${percent}%`, '--ratio': `${ratio}` } as CSSProperties}
        onPointerDown={(event) => {
          if (disabled || event.button !== 0) return
          event.preventDefault()
          wrapRef.current?.focus()
          event.currentTarget.setPointerCapture(event.pointerId)
          draggingRef.current = true
          commitValue(valueFromClientX(event.clientX))
        }}
        onPointerMove={(event) => {
          if (!draggingRef.current) return
          commitValue(valueFromClientX(event.clientX))
        }}
        onPointerUp={(event) => {
          draggingRef.current = false
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
        }}
        onPointerCancel={(event) => {
          draggingRef.current = false
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
        }}
        onKeyDown={handleKeyDown}
      >
        <div className="settings-slider-rail" aria-hidden="true">
          <span />
        </div>
        <span className="settings-slider-thumb" aria-hidden="true" />
      </div>
      <div className="settings-slider-scale" aria-hidden="true">
        <span>{format(min)}</span>
        <span>{format(max)}</span>
      </div>
    </div>
  )
}

function ShortcutGroups({ groups }: { groups: ShortcutGroup[] }) {
  return (
    <div className="settings-shortcut-grid">
      {groups.map((group) => (
        <section key={group.title} className="settings-shortcut-card">
          <h3>{group.title}</h3>
          <ul>
            {group.entries.map((entry) => (
              <li key={`${entry.label}:${entry.keys.join('+')}`}>
                <span>{entry.label}</span>
                <span className="settings-shortcut-keys">
                  {entry.keys.map((key, index) => (
                    <span key={`${key}:${index}`} className="settings-shortcut-key">
                      {index > 0 ? (
                        <span className="settings-shortcut-plus" aria-hidden="true">
                          +
                        </span>
                      ) : null}
                      <Kbd>{key}</Kbd>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** Presentational settings modal with a vertical segmented nav. */
export function SettingsView({
  vaultPath,
  theme,
  themes,
  customThemeColor,
  autosave,
  autosaveDebounceMs,
  viewFontSize,
  uiFontSize,
  backend,
  serverVersion,
  workspaceSwitching,
  recentCount,
  hasTreeRoute,
  cacheStats,
  docCacheMaxAgeMs,
  docCacheMaxEntries,
  dirty,
  saving,
  onClose,
  onSave,
  onThemeChange,
  onCustomThemeColorChange,
  onFontsChange,
  onAutosaveChange,
  onAutosaveDebounceChange,
  onCacheConfigChange,
  onChangeWorkspace,
  onCopyVaultPath,
  onClearRecentDocs,
  onClearTreeRoute,
  onOpenOnboarding,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('general')
  const [shortcutScope, setShortcutScope] = useState<ShortcutScope>('document')
  const [cacheHelpOpen, setCacheHelpOpen] = useState(false)
  const cacheHelpRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const desktop = (
    window as unknown as {
      localNotesDesktop?: { isDesktop?: boolean; platform?: string }
    }
  ).localNotesDesktop
  const customActive = theme === 'custom'
  const activeTab = TABS.find((item) => item.id === tab) ?? TABS[0]

  useEffect(() => {
    if (!cacheHelpOpen) return
    const handlePointerDown = (event: PointerEvent) => {
      if (cacheHelpRef.current && !cacheHelpRef.current.contains(event.target as Node)) {
        setCacheHelpOpen(false)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => document.removeEventListener('pointerdown', handlePointerDown, true)
  }, [cacheHelpOpen])

  const cacheBytesCap = docContentCacheBytesLimit(docCacheMaxEntries)
  const maxCacheBytes = docContentCacheBytesLimit(DOC_CONTENT_CACHE_LIMITS.maxEntries.max)
  const memoryRatio = Math.round((cacheBytesCap / maxCacheBytes) * 100)
  const entriesRatio = Math.round(
    (docCacheMaxEntries / DOC_CONTENT_CACHE_LIMITS.maxEntries.max) * 100,
  )
  const ageRatio = Math.round(
    (docCacheMaxAgeMs / DOC_CONTENT_CACHE_LIMITS.maxAgeMs.max) * 100,
  )
  const currentUsageRatio = Math.round(
    Math.min(1, cacheStats.totalBytes / Math.max(1, cacheStats.maxTotalBytes)) * 100,
  )

  function handleTabKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let next = index
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      next = (index + 1) % TABS.length
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      next = (index - 1 + TABS.length) % TABS.length
    } else if (event.key === 'Home') {
      next = 0
    } else if (event.key === 'End') {
      next = TABS.length - 1
    } else {
      return
    }
    event.preventDefault()
    setTab(TABS[next].id)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className="settings-shell">
      <aside className="settings-rail">
        <div className="settings-rail-head">
          <span className="settings-rail-mark" aria-hidden="true">
            <SettingsIcon />
          </span>
          <div>
            <h2 id="settings-modal-title">设置</h2>
            <span>笺术</span>
          </div>
        </div>

        <nav
          className="settings-nav"
          role="tablist"
          aria-orientation="vertical"
          aria-label="设置分类"
        >
          {TABS.map((item, index) => {
            const Icon = item.Icon
            return (
              <button
                key={item.id}
                ref={(element) => {
                  tabRefs.current[index] = element
                }}
                type="button"
                role="tab"
                id={`settings-tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls={`settings-panel-${item.id}`}
                tabIndex={tab === item.id ? 0 : -1}
                className={clsx('settings-nav-item', tab === item.id && 'active')}
                onClick={() => setTab(item.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                <span className="settings-nav-icon" aria-hidden="true">
                  <Icon />
                </span>
                {item.label}
              </button>
            )
          })}
        </nav>

        <div className="settings-rail-foot">
          {serverVersion ? `笺术 v${serverVersion}` : '笺术'}
        </div>
      </aside>

      <section className="settings-main">
        <header className="settings-main-head">
          <div>
            <h3>{activeTab.label}</h3>
            <p>{activeTab.description}</p>
          </div>
          <IconButton label="关闭设置" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </header>

        <div
          className="settings-panel"
          role="tabpanel"
          id={`settings-panel-${tab}`}
          aria-labelledby={`settings-tab-${tab}`}
        >
          {tab === 'general' ? (
            <div className="settings-sections">
              <section className="settings-card">
                <div className="settings-card-head">
                  <h4>项目路径</h4>
                  <p>
                    所有文档、流程和附件都保存在本地工作区目录中。切换路径只更改当前绑定的工作区，不会删除或修改原目录下的任何内容。
                  </p>
                </div>
                <div className="settings-path-field">
                  <code title={vaultPath}>{vaultPath || '未配置'}</code>
                  <div className="settings-path-actions">
                    <Button
                      variant="secondary"
                      onClick={onCopyVaultPath}
                      disabled={!vaultPath}
                    >
                      复制路径
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={onChangeWorkspace}
                      disabled={workspaceSwitching}
                    >
                      {workspaceSwitching ? '选择中…' : '更改项目路径'}
                    </Button>
                  </div>
                </div>
              </section>

              <section className="settings-card">
                <div className="settings-card-head">
                  <h4>编辑器</h4>
                  <p>修改后立即生效，并自动保存到本地设置。</p>
                </div>
                <div className="settings-row">
                  <div>
                    <div className="settings-row-title">自动保存</div>
                    <div className="settings-row-desc">
                      编辑停止后自动保存 Markdown 文档；关闭后需要手动保存。
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autosave}
                    aria-label="自动保存"
                    className={clsx('settings-switch', autosave && 'is-on')}
                    onClick={() => onAutosaveChange(!autosave)}
                  >
                    <span className="settings-switch-thumb" />
                  </button>
                </div>
                <SliderRow
                  label="自动保存时间"
                  description="停止输入后等待多久触发自动保存。"
                  value={autosaveDebounceMs}
                  min={500}
                  max={5000}
                  step={100}
                  format={formatSeconds}
                  disabled={!autosave}
                  onChange={onAutosaveDebounceChange}
                />
              </section>

              <section className="settings-card">
                <div className="settings-card-head">
                  <h4>引导</h4>
                  <p>重新查看工作区、快速搜索与编辑器的基础操作说明。</p>
                </div>
                <div className="settings-row">
                  <div>
                    <div className="settings-row-title">新手引导</div>
                    <div className="settings-row-desc">可随时重新打开操作导览</div>
                  </div>
                  <Button variant="secondary" onClick={onOpenOnboarding}>
                    打开新手引导
                  </Button>
                </div>
              </section>
            </div>
          ) : null}

          {tab === 'theme' ? (
            <div className="settings-sections">
              <section className="settings-card">
                <div className="settings-card-head">
                  <h4>整体主题颜色</h4>
                  <p>选择内置主题，或使用下方自定义主题生成任意颜色的配色。</p>
                </div>
                <ThemeSwitcher theme={theme} themes={themes} onChange={onThemeChange} />

                <div className={clsx('settings-custom-theme', customActive && 'is-active')}>
                  <div className="settings-custom-theme-head">
                    <div>
                      <div className="settings-row-title">自定义主题</div>
                      <div className="settings-row-desc">
                        选择任意颜色，自动生成完整的浅色主题并即时预览。
                      </div>
                    </div>
                    <span
                      className={clsx(
                        'settings-theme-status',
                        customActive && 'active',
                      )}
                    >
                      {customActive ? '使用中' : '未启用'}
                    </span>
                  </div>
                  <div className="settings-custom-theme-body">
                    <label className="settings-color-picker">
                      <input
                        type="color"
                        className="settings-color-input"
                        aria-label="自定义主题颜色"
                        value={customThemeColor}
                        onChange={(event) => onCustomThemeColorChange(event.target.value)}
                      />
                      <span
                        className="settings-color-swatch"
                        style={{ background: customThemeColor }}
                        aria-hidden="true"
                      />
                      <span className="settings-color-code">
                        {customThemeColor.toUpperCase()}
                      </span>
                    </label>
                    <div
                      className="settings-custom-preview"
                      style={{
                        background: `color-mix(in srgb, ${customThemeColor} 3%, #ffffff)`,
                        borderColor: `color-mix(in srgb, ${customThemeColor} 18%, #e3e3e6)`,
                      }}
                      aria-hidden="true"
                    >
                      <span
                        className="settings-custom-preview-side"
                        style={{
                          background: `color-mix(in srgb, ${customThemeColor} 6%, #ffffff)`,
                        }}
                      />
                      <span className="settings-custom-preview-main">
                        <span
                          className="settings-custom-preview-line"
                          style={{
                            background: `color-mix(in srgb, ${customThemeColor} 8%, #1f2328)`,
                          }}
                        />
                        <span
                          className="settings-custom-preview-pill"
                          style={{ background: customThemeColor }}
                        />
                      </span>
                    </div>
                  </div>
                  <p className="settings-hint">点击色块选择任意颜色，选取后会自动切换到自定义主题。</p>
                </div>
              </section>

              <section className="settings-card">
                <div className="settings-card-head">
                  <h4>视图字体</h4>
                  <p>作用于文档编辑区的正文显示。</p>
                </div>
                <SliderRow
                  label="正文字号"
                  value={viewFontSize}
                  min={13}
                  max={20}
                  step={1}
                  format={(value) => `${value} px`}
                  onChange={(value) => onFontsChange({ viewFontSize: value })}
                />
              </section>

              <section className="settings-card">
                <div className="settings-card-head">
                  <h4>系统字体</h4>
                  <p>作用于侧边栏、顶栏与设置页面等界面文字。</p>
                </div>
                <SliderRow
                  label="界面字号"
                  value={uiFontSize}
                  min={12}
                  max={17}
                  step={1}
                  format={(value) => `${value} px`}
                  onChange={(value) => onFontsChange({ uiFontSize: value })}
                />
              </section>
            </div>
          ) : null}

          {tab === 'tools' ? (
            <div className="settings-sections">
              <section className="settings-card settings-empty">
                <span className="settings-empty-icon" aria-hidden="true">
                  <WrenchIcon />
                </span>
                <h4>工具配置</h4>
                <p>暂未配置工具项，后续将在这里接入导入、导出等工具设置。</p>
              </section>
            </div>
          ) : null}

          {tab === 'cache' ? (
            <div className="settings-sections">
              <section className="settings-card">
                <div className="settings-card-head">
                  <h4>本地记录</h4>
                  <p>清理保存在当前浏览器中的使用记录，不会影响任何文档内容。</p>
                </div>
                <div className="settings-row">
                  <div>
                    <div className="settings-row-title">最近打开记录</div>
                    <div className="settings-row-desc">
                      快速搜索中显示最近打开的文档，当前记录 {recentCount} 条（最多 5 条）。
                    </div>
                  </div>
                  <Button variant="secondary" onClick={onClearRecentDocs}>
                    清空记录
                  </Button>
                </div>
                <div className="settings-row">
                  <div>
                    <div className="settings-row-title">文件树定位记录</div>
                    <div className="settings-row-desc">
                      记住上次停留在文件树中的位置，便于重新打开时恢复。
                    </div>
                  </div>
                  <Button variant="secondary" onClick={onClearTreeRoute} disabled={!hasTreeRoute}>
                    {hasTreeRoute ? '清除定位' : '暂无记录'}
                  </Button>
                </div>
              </section>

              <section className="settings-card">
                <div className="settings-card-head">
                  <div className="settings-card-title-row">
                    <h4>文档内容缓存</h4>
                    <div className="settings-help" ref={cacheHelpRef}>
                      <button
                        type="button"
                        className="settings-help-button"
                        aria-label="查看性能占用比例"
                        aria-expanded={cacheHelpOpen}
                        onClick={() => setCacheHelpOpen((open) => !open)}
                      >
                        <HelpIcon />
                      </button>
                      {cacheHelpOpen ? (
                        <div className="settings-help-popover" role="note">
                          <div className="settings-help-title">性能占用比例（估算）</div>
                          <p className="settings-help-desc">
                            缓存保留越久、条数越多，重复打开文档时命中越多，同时占用更多内存。
                          </p>
                          <div className="settings-help-meter">
                            <div className="settings-help-meter-head">
                              <span>内存占用上限</span>
                              <span>
                                {formatMb(cacheBytesCap)} · {memoryRatio}%
                              </span>
                            </div>
                            <div className="settings-help-bar" aria-hidden="true">
                              <span style={{ width: `${memoryRatio}%` }} />
                            </div>
                          </div>
                          <div className="settings-help-meter">
                            <div className="settings-help-meter-head">
                              <span>缓存条目容量</span>
                              <span>
                                {docCacheMaxEntries} 篇 · {entriesRatio}%
                              </span>
                            </div>
                            <div className="settings-help-bar" aria-hidden="true">
                              <span style={{ width: `${entriesRatio}%` }} />
                            </div>
                          </div>
                          <div className="settings-help-meter">
                            <div className="settings-help-meter-head">
                              <span>缓存保留时长</span>
                              <span>
                                {docCacheMaxAgeMs / 1000} 秒 · {ageRatio}%
                              </span>
                            </div>
                            <div className="settings-help-bar" aria-hidden="true">
                              <span style={{ width: `${ageRatio}%` }} />
                            </div>
                          </div>
                          <div className="settings-help-actual">
                            当前运行中：已缓存 {cacheStats.entries} 篇，占用{' '}
                            {formatMb(cacheStats.totalBytes)} / {formatMb(cacheStats.maxTotalBytes)}
                            （{currentUsageRatio}%）。
                          </div>
                          <p className="settings-help-foot">
                            比例按可配置的最大范围估算；实际内存占用取决于文档大小，单篇超过 2 MB 不会进入缓存。
                          </p>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <p>
                    调整缓存保留时长与最大保留篇数，保存后立即应用到文档读取缓存。超出限制时优先淘汰最早缓存的文档。
                  </p>
                </div>

                <div className="settings-cache-presets" role="group" aria-label="按设备性能推荐">
                  {CACHE_PRESETS.map((preset) => {
                    const active =
                      docCacheMaxAgeMs === preset.maxAgeMs &&
                      docCacheMaxEntries === preset.maxEntries
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={clsx('settings-cache-preset', active && 'active')}
                        aria-pressed={active}
                        onClick={() =>
                          onCacheConfigChange({
                            docCacheMaxAgeMs: preset.maxAgeMs,
                            docCacheMaxEntries: preset.maxEntries,
                          })
                        }
                      >
                        <span className="settings-cache-preset-name">{preset.name}</span>
                        <span className="settings-cache-preset-hint">{preset.hint}</span>
                        <span className="settings-cache-preset-value">
                          {preset.maxAgeMs / 1000} 秒 · {preset.maxEntries} 篇
                        </span>
                      </button>
                    )
                  })}
                </div>

                <SliderRow
                  label="过期时间"
                  description="缓存超过该时长后自动失效，并在下次读取时重新加载。"
                  value={docCacheMaxAgeMs}
                  min={DOC_CONTENT_CACHE_LIMITS.maxAgeMs.min}
                  max={DOC_CONTENT_CACHE_LIMITS.maxAgeMs.max}
                  step={DOC_CONTENT_CACHE_LIMITS.maxAgeMs.step}
                  format={(value) => `${value / 1000} 秒`}
                  onChange={(value) => onCacheConfigChange({ docCacheMaxAgeMs: value })}
                />
                <SliderRow
                  label="最多保留"
                  description="最多同时缓存多少篇文档，超出后淘汰最早缓存的条目。"
                  value={docCacheMaxEntries}
                  min={DOC_CONTENT_CACHE_LIMITS.maxEntries.min}
                  max={DOC_CONTENT_CACHE_LIMITS.maxEntries.max}
                  step={DOC_CONTENT_CACHE_LIMITS.maxEntries.step}
                  format={(value) => `${value} 篇`}
                  onChange={(value) => onCacheConfigChange({ docCacheMaxEntries: value })}
                />

                <div className="settings-cache-summary">
                  按当前配置，缓存内存上限约 {formatMb(cacheBytesCap)}；当前已缓存{' '}
                  {cacheStats.entries} 篇（{formatMb(cacheStats.totalBytes)}）。保存后立即应用。
                </div>
              </section>
            </div>
          ) : null}

          {tab === 'shortcuts' ? (
            <div className="settings-sections">
              <section className="settings-card">
                <div className="settings-card-head">
                  <h4>快捷键</h4>
                  <p>以下均为当前系统实际绑定的快捷键；按视图切换查看。</p>
                </div>
                <div className="settings-subtabs" role="tablist" aria-label="快捷键视图">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={shortcutScope === 'document'}
                    className={clsx(
                      'settings-subtab',
                      shortcutScope === 'document' && 'active',
                    )}
                    onClick={() => setShortcutScope('document')}
                  >
                    文档视图
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={shortcutScope === 'flow'}
                    className={clsx(
                      'settings-subtab',
                      shortcutScope === 'flow' && 'active',
                    )}
                    onClick={() => setShortcutScope('flow')}
                  >
                    流程视图
                  </button>
                </div>
                <ShortcutGroups
                  groups={
                    shortcutScope === 'document'
                      ? DOCUMENT_SHORTCUT_GROUPS
                      : FLOW_SHORTCUT_GROUPS
                  }
                />
              </section>

              <section className="settings-card">
                <div className="settings-card-head">
                  <h4>自定义快捷键</h4>
                  <p>
                    评估结论：可以支持，但需要先把分散在快速搜索、文档、流程画布和文件树中的按键处理统一到快捷键注册表，并在启动时加载用户键位覆盖；BlockSuite 编辑器内部快捷键还需通过其 keymap 扩展点接入。当前版本先只读展示，统一注册表完成后可在此基础上开放自定义。
                  </p>
                </div>
              </section>
            </div>
          ) : null}

          {tab === 'about' ? (
            <div className="settings-sections">
              <section className="settings-card settings-about">
                <div className="settings-brand">
                  <BrandLogo size={46} />
                  <div>
                    <h4>笺术</h4>
                    <p>本地优先的 Markdown 知识库</p>
                  </div>
                </div>
                <div className="settings-about-rows">
                  <div className="settings-row">
                    <span className="settings-row-title">版本</span>
                    <span>{serverVersion || '—'}</span>
                  </div>
                  <div className="settings-row">
                    <span className="settings-row-title">后端服务</span>
                    <span className="status-row">
                      <StatusDot tone={BACKEND_TONES[backend]} />
                      {BACKEND_LABELS[backend]}
                    </span>
                  </div>
                  <div className="settings-row">
                    <span className="settings-row-title">运行环境</span>
                    <span>
                      {desktop?.isDesktop ? '桌面端' : '浏览器'}
                      {desktop?.platform ? ` · ${desktop.platform}` : ''}
                    </span>
                  </div>
                  <div className="settings-row">
                    <span className="settings-row-title">编辑器</span>
                    <span>BlockSuite（AFFiNE 同源块编辑器）</span>
                  </div>
                  <div className="settings-row">
                    <span className="settings-row-title">数据存储</span>
                    <span>Markdown 文件 + SQLite 索引</span>
                  </div>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </section>

      <footer className="settings-footer">
        <span className={clsx('settings-footer-hint', dirty && 'is-dirty')}>
          {dirty
            ? '有未保存的修改，关闭后将恢复为已保存的配置'
            : '当前配置已保存'}
        </span>
        <div className="settings-footer-actions">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" onClick={onSave} disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </Button>
        </div>
      </footer>
    </div>
  )
}
