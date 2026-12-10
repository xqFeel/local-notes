import { defineStore } from 'pinia'

import { api } from '@/api/client'

export interface ThemeOption {
  id: string
  name: string
  builtin: boolean
}

interface SettingsResponse {
  vault_path: string | null
  theme: string
  last_doc_path: string | null
  ui: Record<string, unknown>
}

interface ThemesResponse {
  items: ThemeOption[]
}

const FALLBACK_THEMES: ThemeOption[] = [
  { id: 'light', name: '浅色', builtin: true },
  { id: 'dark', name: '深色', builtin: true },
]

function cachedTheme(): string {
  try {
    return localStorage.getItem('custom-notes:theme') || 'light'
  } catch {
    return 'light'
  }
}

export const useSettingsStore = defineStore('settings', {
  state: () => ({
    loaded: false,
    vaultPath: '',
    theme: cachedTheme(),
    themes: [...FALLBACK_THEMES] as ThemeOption[],
  }),
  actions: {
    applyTheme(theme: string) {
      const linkId = 'custom-notes-theme'
      const existing = document.getElementById(linkId) as HTMLLinkElement | null

      if (theme === 'light' || theme === 'dark') {
        existing?.remove()
        document.documentElement.dataset.theme = theme
        window.dispatchEvent(new Event('custom-notes:theme-applied'))
        return
      }

      const link = existing ?? document.createElement('link')
      if (!existing) {
        link.id = linkId
        link.rel = 'stylesheet'
        document.head.appendChild(link)
      }
      link.onload = () => window.dispatchEvent(new Event('custom-notes:theme-applied'))
      link.onerror = () => window.dispatchEvent(new Event('custom-notes:theme-applied'))
      link.href = `/api/themes/${encodeURIComponent(theme)}.css`

      document.documentElement.dataset.theme = theme
    },
    async load() {
      if (this.loaded) return

      try {
        const data = await api.get<SettingsResponse>('/settings')
        this.vaultPath = data.vault_path ?? ''
        this.theme = data.theme || this.theme
      } catch (error) {
        console.error('Failed to load settings', error)
      }
      this.applyTheme(this.theme)

      try {
        const themes = await api.get<ThemesResponse>('/themes')
        if (themes.items.length > 0) {
          this.themes = themes.items
        }
      } catch {
        // The theme endpoint arrives in M4; keep the built-in pair for now.
        this.themes = [...FALLBACK_THEMES]
      }

      this.loaded = true
    },
    async setTheme(theme: string) {
      this.theme = theme
      this.applyTheme(theme)
      try {
        localStorage.setItem('custom-notes:theme', theme)
      } catch {
        /* ignore storage failures */
      }
      try {
        await api.put('/settings', { theme })
      } catch (error) {
        console.error('Failed to persist theme', error)
      }
    },
  },
})
