import { api, APP_EVENT } from '@custom-notes/shared'
import { create } from 'zustand'

export interface ThemeOption {
  id: string
  name: string
  builtin: boolean
}

interface EditorSettings {
  autosave?: boolean
  autosave_debounce_ms?: number
}

interface SettingsResponse {
  vault_path: string | null
  theme: string
  last_doc_path: string | null
  ui: Record<string, unknown>
  editor?: EditorSettings
}

interface ThemesResponse {
  items: ThemeOption[]
}

const FALLBACK_THEMES: ThemeOption[] = [
  { id: 'light', name: '浅色', builtin: true },
  { id: 'dark', name: '深色', builtin: true },
  { id: 'light-yellow', name: '浅黄', builtin: true },
  { id: 'light-green', name: '浅绿', builtin: true },
  { id: 'light-pink', name: '浅粉', builtin: true },
  { id: 'light-purple', name: '浅紫', builtin: true },
  { id: 'light-blue', name: '浅蓝', builtin: true },
  { id: 'light-red', name: '浅红', builtin: true },
]

const BUILTIN_THEME_IDS = new Set(FALLBACK_THEMES.map((theme) => theme.id))

function cachedTheme(): string {
  try {
    return localStorage.getItem('custom-notes:theme') || 'light-blue'
  } catch {
    return 'light-blue'
  }
}

function applyThemeToDocument(theme: string) {
  const linkId = 'custom-notes-theme'
  const existing = document.getElementById(linkId) as HTMLLinkElement | null

  if (BUILTIN_THEME_IDS.has(theme)) {
    existing?.remove()
    document.documentElement.dataset.theme = theme
    window.dispatchEvent(new Event(APP_EVENT.themeApplied))
    return
  }

  const link = existing ?? document.createElement('link')
  if (!existing) {
    link.id = linkId
    link.rel = 'stylesheet'
    document.head.appendChild(link)
  }
  link.onload = () => window.dispatchEvent(new Event(APP_EVENT.themeApplied))
  link.onerror = () => window.dispatchEvent(new Event(APP_EVENT.themeApplied))
  link.href = `/api/themes/${encodeURIComponent(theme)}.css`

  document.documentElement.dataset.theme = theme
}

interface SettingsState {
  loaded: boolean
  vaultPath: string
  theme: string
  themes: ThemeOption[]
  autosave: boolean
  autosaveDebounceMs: number
  load: () => Promise<void>
  setTheme: (theme: string) => Promise<void>
  applyTheme: (theme: string) => void
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  loaded: false,
  vaultPath: '',
  theme: cachedTheme(),
  themes: [...FALLBACK_THEMES],
  autosave: true,
  autosaveDebounceMs: 1500,

  applyTheme: (theme) => applyThemeToDocument(theme),

  load: async () => {
    if (get().loaded) return

    try {
      const data = await api.get<SettingsResponse>('/settings')
      set({
        vaultPath: data.vault_path ?? '',
        theme: data.theme || get().theme,
        autosave: data.editor?.autosave ?? true,
        autosaveDebounceMs: data.editor?.autosave_debounce_ms ?? 1500,
      })
    } catch (error) {
      console.error('Failed to load settings', error)
    }
    applyThemeToDocument(get().theme)
    try {
      localStorage.setItem('custom-notes:theme', get().theme)
    } catch {
      // Ignore storage failures.
    }

    try {
      const themes = await api.get<ThemesResponse>('/themes')
      if (themes.items.length > 0) set({ themes: themes.items })
    } catch {
      // The theme endpoint may be unavailable; keep the built-in pair.
      set({ themes: [...FALLBACK_THEMES] })
    }

    set({ loaded: true })
  },

  setTheme: async (theme) => {
    set({ theme })
    applyThemeToDocument(theme)
    try {
      localStorage.setItem('custom-notes:theme', theme)
    } catch {
      // Ignore storage failures.
    }
    try {
      await api.put('/settings', { theme })
    } catch (error) {
      console.error('Failed to persist theme', error)
    }
  },
}))
