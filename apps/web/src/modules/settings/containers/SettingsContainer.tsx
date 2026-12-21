import { api, APP_EVENT } from '@local-notes/shared'
import { useEffect, useState } from 'react'
import { SettingsView, type BackendStatus, type IndexStatus } from '../components/SettingsView'
import { useSettingsStore } from '../store/settingsStore'

export function SettingsContainer() {
  const vaultPath = useSettingsStore((state) => state.vaultPath)
  const theme = useSettingsStore((state) => state.theme)
  const themes = useSettingsStore((state) => state.themes)
  const setTheme = useSettingsStore((state) => state.setTheme)

  const [backend, setBackend] = useState<BackendStatus>('checking')
  const [indexStatus, setIndexStatus] = useState<IndexStatus>({
    state: 'idle',
    total: 0,
    processed: 0,
  })

  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        await api.get<{ status: string }>('/health')
        if (active) setBackend('ok')
      } catch {
        if (active) setBackend('error')
      }
      try {
        const status = await api.get<IndexStatus>('/index/status')
        if (active) setIndexStatus(status)
      } catch {
        // Keep the last known state; the backend badge covers connectivity.
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 5000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])

  return (
    <SettingsView
      vaultPath={vaultPath}
      theme={theme}
      themes={themes}
      onThemeChange={(next) => void setTheme(next)}
      backend={backend}
      indexStatus={indexStatus}
      onOpenOnboarding={() =>
        window.dispatchEvent(new CustomEvent(APP_EVENT.openOnboarding))
      }
    />
  )
}
