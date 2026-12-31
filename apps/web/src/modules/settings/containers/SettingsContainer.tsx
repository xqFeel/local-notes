import {
  api,
  APP_EVENT,
  getDocContentCacheStats,
  markWorkspaceReady,
  readRecentDocs,
  type DocContentCacheStats,
} from '@local-notes/shared'
import { Modal } from '@local-notes/ui'
import { useCallback, useEffect, useState } from 'react'
import { confirmAction, notice } from '@/modules/feedback'
import { folderImportApi } from '@/modules/folder-import'
import { SettingsView, type BackendStatus } from '../components/SettingsView'
import {
  useSettingsStore,
  type SettingsDraft,
} from '../store/settingsStore'

const RECENT_DOCS_KEY = 'local-notes:recent-docs'
const TREE_ROUTE_KEY = 'local-notes:tree-last-route:v1'

interface HealthResponse {
  status: string
  version?: string
}

function hasStoredTreeRoute(): boolean {
  try {
    return Boolean(localStorage.getItem(TREE_ROUTE_KEY))
  } catch {
    return false
  }
}

function readSavedDraft(): SettingsDraft {
  const state = useSettingsStore.getState()
  return {
    theme: state.theme,
    customThemeColor: state.customThemeColor,
    viewFontSize: state.viewFontSize,
    uiFontSize: state.uiFontSize,
    autosave: state.autosave,
    autosaveDebounceMs: state.autosaveDebounceMs,
    docCacheMaxAgeMs: state.docCacheMaxAgeMs,
    docCacheMaxEntries: state.docCacheMaxEntries,
  }
}

export function SettingsContainer() {
  const modalOpen = useSettingsStore((state) => state.modalOpen)
  const closeModal = useSettingsStore((state) => state.closeModal)
  const vaultPath = useSettingsStore((state) => state.vaultPath)
  const themes = useSettingsStore((state) => state.themes)
  const savedTheme = useSettingsStore((state) => state.theme)
  const savedCustomThemeColor = useSettingsStore((state) => state.customThemeColor)
  const savedViewFontSize = useSettingsStore((state) => state.viewFontSize)
  const savedUiFontSize = useSettingsStore((state) => state.uiFontSize)
  const savedAutosave = useSettingsStore((state) => state.autosave)
  const savedAutosaveDebounceMs = useSettingsStore((state) => state.autosaveDebounceMs)
  const savedDocCacheMaxAgeMs = useSettingsStore((state) => state.docCacheMaxAgeMs)
  const savedDocCacheMaxEntries = useSettingsStore((state) => state.docCacheMaxEntries)
  const previewTheme = useSettingsStore((state) => state.previewTheme)
  const previewFonts = useSettingsStore((state) => state.previewFonts)
  const commitDraft = useSettingsStore((state) => state.commitDraft)

  const [draft, setDraft] = useState<SettingsDraft>(() => readSavedDraft())
  const [saving, setSaving] = useState(false)
  const [backend, setBackend] = useState<BackendStatus>('checking')
  const [serverVersion, setServerVersion] = useState('')
  const [workspaceSwitching, setWorkspaceSwitching] = useState(false)
  const [recentCount, setRecentCount] = useState(() => readRecentDocs().length)
  const [hasTreeRoute, setHasTreeRoute] = useState(hasStoredTreeRoute)
  const [cacheStats, setCacheStats] = useState<DocContentCacheStats>(() =>
    getDocContentCacheStats(),
  )

  const dirty =
    draft.theme !== savedTheme ||
    draft.customThemeColor !== savedCustomThemeColor ||
    draft.viewFontSize !== savedViewFontSize ||
    draft.uiFontSize !== savedUiFontSize ||
    draft.autosave !== savedAutosave ||
    draft.autosaveDebounceMs !== savedAutosaveDebounceMs ||
    draft.docCacheMaxAgeMs !== savedDocCacheMaxAgeMs ||
    draft.docCacheMaxEntries !== savedDocCacheMaxEntries

  const refreshHealth = useCallback(async () => {
    try {
      const health = await api.get<HealthResponse>('/health')
      setBackend('ok')
      setServerVersion(health.version ?? '')
    } catch {
      setBackend('error')
    }
  }, [])

  useEffect(() => {
    void refreshHealth()
    const timer = window.setInterval(() => void refreshHealth(), 10000)
    return () => window.clearInterval(timer)
  }, [refreshHealth])

  useEffect(() => {
    if (!modalOpen) return
    setDraft(readSavedDraft())
    setSaving(false)
    setRecentCount(readRecentDocs().length)
    setHasTreeRoute(hasStoredTreeRoute())
    setCacheStats(getDocContentCacheStats())
  }, [modalOpen])

  useEffect(() => {
    if (!modalOpen) return
    const timer = window.setInterval(() => {
      setCacheStats(getDocContentCacheStats())
    }, 1500)
    return () => window.clearInterval(timer)
  }, [modalOpen])

  useEffect(() => {
    if (modalOpen) return
    const state = useSettingsStore.getState()
    previewTheme(state.theme, state.customThemeColor)
    previewFonts({
      viewFontSize: state.viewFontSize,
      uiFontSize: state.uiFontSize,
    })
  }, [modalOpen, previewTheme, previewFonts])

  function revertPreview() {
    const state = useSettingsStore.getState()
    previewTheme(state.theme, state.customThemeColor)
    previewFonts({
      viewFontSize: state.viewFontSize,
      uiFontSize: state.uiFontSize,
    })
  }

  function handleClose() {
    if (saving) return
    revertPreview()
    closeModal()
  }

  async function handleSave() {
    if (saving) return
    setSaving(true)
    try {
      await commitDraft(draft)
      notice.success('设置已保存')
      setSaving(false)
      closeModal()
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '保存设置失败')
      setSaving(false)
    }
  }

  async function handleChangeWorkspace() {
    if (workspaceSwitching) return
    setWorkspaceSwitching(true)
    try {
      const picked = await folderImportApi.pickFolder()
      if (picked.cancelled || !picked.path) return
      const nextPath = picked.path
      if (nextPath === vaultPath) {
        notice.info('所选目录就是当前项目路径')
        return
      }

      let inspectionText = ''
      try {
        const inspection = await folderImportApi.inspectWorkspace(nextPath)
        const parts = [
          `该目录包含 ${inspection.markdown} 篇 Markdown 文档、${inspection.flows} 个流程文件`,
        ]
        if (inspection.otherFiles > 0) {
          parts.push(`另有 ${inspection.otherFiles} 个其他文件不会显示在目录树中`)
        }
        inspectionText = `${parts.join('，')}。\n\n`
      } catch {
        // The switch can still proceed if the summary check fails.
      }

      const confirmed = await confirmAction({
        title: '切换项目路径',
        message:
          `即将切换到新的项目路径：\n${nextPath}\n\n` +
          inspectionText +
          '切换不会删除或修改当前目录下的任何内容，旧目录中的文件会原样保留。\n\n' +
          '切换完成后页面将重新加载。',
        confirmText: '确认切换',
        danger: true,
      })
      if (!confirmed) return

      const response = await api.put<{ path?: string }>('/vault', { path: nextPath })
      markWorkspaceReady()
      notice.success(`已切换项目路径：${response.path ?? nextPath}，即将重新加载…`)
      window.setTimeout(() => window.location.reload(), 350)
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '切换项目路径失败')
    } finally {
      setWorkspaceSwitching(false)
    }
  }

  async function handleCopyVaultPath() {
    if (!vaultPath) return
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(vaultPath)
      notice.success('已复制项目路径')
    } catch {
      notice.error('复制路径失败')
    }
  }

  function handleClearRecentDocs() {
    try {
      localStorage.removeItem(RECENT_DOCS_KEY)
      setRecentCount(0)
      notice.success('已清空最近打开记录')
    } catch {
      notice.error('清理本地记录失败')
    }
  }

  function handleClearTreeRoute() {
    try {
      localStorage.removeItem(TREE_ROUTE_KEY)
      setHasTreeRoute(false)
      notice.success('已清除文件树定位记录')
    } catch {
      notice.error('清理本地记录失败')
    }
  }

  function handleThemeChange(theme: string) {
    const next = { ...draft, theme }
    setDraft(next)
    previewTheme(next.theme, next.customThemeColor)
  }

  function handleCustomThemeColorChange(color: string) {
    const next = { ...draft, customThemeColor: color, theme: 'custom' }
    setDraft(next)
    previewTheme(next.theme, next.customThemeColor)
  }

  function handleFontsChange(patch: Partial<{ viewFontSize: number; uiFontSize: number }>) {
    const next = { ...draft, ...patch }
    setDraft(next)
    previewFonts({
      viewFontSize: next.viewFontSize,
      uiFontSize: next.uiFontSize,
    })
  }

  return (
    <Modal
      open={modalOpen}
      onClose={handleClose}
      className="settings-modal"
      overlayClassName="settings-modal-overlay"
      labelledBy="settings-modal-title"
      closeOnBackdrop={false}
    >
      <SettingsView
        vaultPath={vaultPath}
        theme={draft.theme}
        themes={themes}
        customThemeColor={draft.customThemeColor}
        autosave={draft.autosave}
        autosaveDebounceMs={draft.autosaveDebounceMs}
        viewFontSize={draft.viewFontSize}
        uiFontSize={draft.uiFontSize}
        backend={backend}
        serverVersion={serverVersion}
        workspaceSwitching={workspaceSwitching}
        recentCount={recentCount}
        hasTreeRoute={hasTreeRoute}
        cacheStats={cacheStats}
        docCacheMaxAgeMs={draft.docCacheMaxAgeMs}
        docCacheMaxEntries={draft.docCacheMaxEntries}
        dirty={dirty}
        saving={saving}
        onClose={handleClose}
        onSave={() => void handleSave()}
        onThemeChange={handleThemeChange}
        onCustomThemeColorChange={handleCustomThemeColorChange}
        onFontsChange={handleFontsChange}
        onAutosaveChange={(next) => setDraft({ ...draft, autosave: next })}
        onAutosaveDebounceChange={(ms) =>
          setDraft({ ...draft, autosaveDebounceMs: ms })
        }
        onCacheConfigChange={(patch) => setDraft({ ...draft, ...patch })}
        onChangeWorkspace={() => void handleChangeWorkspace()}
        onCopyVaultPath={() => void handleCopyVaultPath()}
        onClearRecentDocs={handleClearRecentDocs}
        onClearTreeRoute={handleClearTreeRoute}
        onOpenOnboarding={() => {
          handleClose()
          window.dispatchEvent(new CustomEvent(APP_EVENT.openOnboarding))
        }}
      />
    </Modal>
  )
}
