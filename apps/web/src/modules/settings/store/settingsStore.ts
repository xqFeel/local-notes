import {
  api,
  APP_EVENT,
  configureDocContentCache,
  DOC_CONTENT_CACHE_DEFAULTS,
  DOC_CONTENT_CACHE_LIMITS,
} from '@local-notes/shared'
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

interface UiSettings {
  custom_theme_color?: string
  view_font_size?: number
  ui_font_size?: number
}

interface CacheSettings {
  doc_max_age_ms?: number
  doc_max_entries?: number
}

interface SettingsResponse {
  vault_path: string | null
  theme: string
  last_doc_path: string | null
  ui: UiSettings
  editor?: EditorSettings
  cache?: CacheSettings
}

interface ThemesResponse {
  items: ThemeOption[]
}

export interface FontSettings {
  viewFontSize: number
  uiFontSize: number
}

export const DEFAULT_CUSTOM_THEME_COLOR = '#2563eb'
export const DEFAULT_FONTS: FontSettings = {
  viewFontSize: 15,
  uiFontSize: 14,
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
const CUSTOM_THEME_ID = 'custom'
const APPEARANCE_CACHE_KEY = 'local-notes:appearance'
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

const CUSTOM_THEME_VAR_NAMES = [
  '--bg',
  '--bg-elevated',
  '--surface',
  '--surface-hover',
  '--border',
  '--border-strong',
  '--text',
  '--text-muted',
  '--text-faint',
  '--accent',
  '--accent-hover',
  '--accent-text',
  '--link',
  '--link-hover',
  '--code-bg',
  '--code-text',
  '--selection',
  '--graph-bg',
  '--graph-node-current',
  '--graph-link',
  '--graph-label',
]

function isValidColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value)
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, number))
}

function accentTextColor(color: string): string {
  const r = parseInt(color.slice(1, 3), 16)
  const g = parseInt(color.slice(3, 5), 16)
  const b = parseInt(color.slice(5, 7), 16)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.62 ? '#111827' : '#ffffff'
}

function buildCustomThemeVars(color: string): Record<string, string> {
  return {
    '--bg': `color-mix(in srgb, ${color} 3%, #ffffff)`,
    '--bg-elevated': `color-mix(in srgb, ${color} 1.5%, #ffffff)`,
    '--surface': `color-mix(in srgb, ${color} 6%, #ffffff)`,
    '--surface-hover': `color-mix(in srgb, ${color} 11%, #f3f3f4)`,
    '--border': `color-mix(in srgb, ${color} 18%, #e3e3e6)`,
    '--border-strong': `color-mix(in srgb, ${color} 34%, #c9c9cf)`,
    '--text': `color-mix(in srgb, ${color} 8%, #1f2328)`,
    '--text-muted': `color-mix(in srgb, ${color} 12%, #5a626c)`,
    '--text-faint': `color-mix(in srgb, ${color} 12%, #6b7280)`,
    '--accent': color,
    '--accent-hover': `color-mix(in srgb, ${color} 86%, #000000)`,
    '--accent-text': accentTextColor(color),
    '--link': `color-mix(in srgb, ${color} 82%, #000000)`,
    '--link-hover': `color-mix(in srgb, ${color} 68%, #000000)`,
    '--code-bg': `color-mix(in srgb, ${color} 5%, #f4f4f5)`,
    '--code-text': '#24292f',
    '--selection': `color-mix(in srgb, ${color} 28%, #ffffff)`,
    '--graph-bg': `color-mix(in srgb, ${color} 3%, #ffffff)`,
    '--graph-node-current': color,
    '--graph-link': `color-mix(in srgb, ${color} 18%, #e3e3e6)`,
    '--graph-label': `color-mix(in srgb, ${color} 8%, #1f2328)`,
  }
}

function clearCustomThemeVars() {
  const style = document.documentElement.style
  for (const name of CUSTOM_THEME_VAR_NAMES) style.removeProperty(name)
}

function cachedTheme(): string {
  try {
    return localStorage.getItem('local-notes:theme') || 'light-blue'
  } catch {
    return 'light-blue'
  }
}

function cachedAppearance(): { color: string; fonts: FontSettings } {
  try {
    const raw = localStorage.getItem(APPEARANCE_CACHE_KEY)
    if (!raw) {
      return { color: DEFAULT_CUSTOM_THEME_COLOR, fonts: { ...DEFAULT_FONTS } }
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return {
      color: isValidColor(parsed.color) ? parsed.color : DEFAULT_CUSTOM_THEME_COLOR,
      fonts: {
        viewFontSize: clampNumber(
          parsed.viewFontSize,
          DEFAULT_FONTS.viewFontSize,
          13,
          20,
        ),
        uiFontSize: clampNumber(parsed.uiFontSize, DEFAULT_FONTS.uiFontSize, 12, 17),
      },
    }
  } catch {
    return { color: DEFAULT_CUSTOM_THEME_COLOR, fonts: { ...DEFAULT_FONTS } }
  }
}

function applyThemeToDocument(theme: string, customColor: string) {
  const linkId = 'local-notes-theme'
  const existing = document.getElementById(linkId) as HTMLLinkElement | null
  const root = document.documentElement

  if (theme === CUSTOM_THEME_ID && isValidColor(customColor)) {
    existing?.remove()
    clearCustomThemeVars()
    const vars = buildCustomThemeVars(customColor)
    for (const [name, value] of Object.entries(vars)) {
      root.style.setProperty(name, value)
    }
    root.dataset.theme = CUSTOM_THEME_ID
    window.dispatchEvent(new Event(APP_EVENT.themeApplied))
    return
  }

  clearCustomThemeVars()

  if (BUILTIN_THEME_IDS.has(theme)) {
    existing?.remove()
    root.dataset.theme = theme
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

  root.dataset.theme = theme
}

function applyFontsToDocument(settings: FontSettings) {
  const root = document.documentElement
  const size = settings.viewFontSize

  root.style.setProperty('--affine-font-base', `${size}px`)
  root.style.setProperty('--affine-font-sm', `${Math.max(11, size - 1)}px`)
  root.style.setProperty('--affine-font-xs', `${Math.max(10, size - 3)}px`)
  root.style.setProperty('--affine-font-h-6', `${size + 3}px`)
  root.style.setProperty('--affine-font-h-5', `${size + 5}px`)
  root.style.setProperty('--affine-font-h-4', `${size + 7}px`)
  root.style.setProperty('--affine-font-h-3', `${size + 9}px`)
  root.style.setProperty('--affine-font-h-2', `${size + 11}px`)
  root.style.setProperty('--affine-font-h-1', `${size + 13}px`)
  root.style.setProperty('--affine-font-title', `${size + 21}px`)
  root.style.setProperty('--ui-font-size', `${settings.uiFontSize}px`)
  root.style.fontSize = `${settings.uiFontSize + 2}px`
}

function cacheAppearance(color: string, fonts: FontSettings) {
  try {
    localStorage.setItem(
      APPEARANCE_CACHE_KEY,
      JSON.stringify({ color, viewFontSize: fonts.viewFontSize, uiFontSize: fonts.uiFontSize }),
    )
  } catch {
    // Ignore storage failures.
  }
}

export interface SettingsDraft extends FontSettings {
  theme: string
  customThemeColor: string
  autosave: boolean
  autosaveDebounceMs: number
  docCacheMaxAgeMs: number
  docCacheMaxEntries: number
}

interface SettingsState extends FontSettings {
  loaded: boolean
  vaultPath: string
  theme: string
  themes: ThemeOption[]
  customThemeColor: string
  autosave: boolean
  autosaveDebounceMs: number
  docCacheMaxAgeMs: number
  docCacheMaxEntries: number
  modalOpen: boolean
  load: () => Promise<void>
  openModal: () => void
  closeModal: () => void
  previewTheme: (theme: string, customThemeColor: string) => void
  previewFonts: (fonts: FontSettings) => void
  commitDraft: (draft: SettingsDraft) => Promise<void>
  applyTheme: (theme: string) => void
}

const initialAppearance = cachedAppearance()

export const useSettingsStore = create<SettingsState>((set, get) => ({
  loaded: false,
  vaultPath: '',
  theme: cachedTheme(),
  themes: [...FALLBACK_THEMES],
  customThemeColor: initialAppearance.color,
  autosave: true,
  autosaveDebounceMs: 1500,
  docCacheMaxAgeMs: DOC_CONTENT_CACHE_DEFAULTS.maxAgeMs,
  docCacheMaxEntries: DOC_CONTENT_CACHE_DEFAULTS.maxEntries,
  modalOpen: false,
  ...initialAppearance.fonts,

  applyTheme: (theme) => applyThemeToDocument(theme, get().customThemeColor),

  openModal: () => set({ modalOpen: true }),
  closeModal: () => set({ modalOpen: false }),

  previewTheme: (theme, customThemeColor) => {
    if (!isValidColor(customThemeColor)) return
    applyThemeToDocument(theme, customThemeColor)
  },

  previewFonts: (fonts) => {
    applyFontsToDocument({
      viewFontSize: clampNumber(fonts.viewFontSize, DEFAULT_FONTS.viewFontSize, 13, 20),
      uiFontSize: clampNumber(fonts.uiFontSize, DEFAULT_FONTS.uiFontSize, 12, 17),
    })
  },

  commitDraft: async (draft) => {
    const next: SettingsDraft = {
      theme: draft.theme,
      customThemeColor: isValidColor(draft.customThemeColor)
        ? draft.customThemeColor
        : DEFAULT_CUSTOM_THEME_COLOR,
      viewFontSize: clampNumber(
        draft.viewFontSize,
        DEFAULT_FONTS.viewFontSize,
        13,
        20,
      ),
      uiFontSize: clampNumber(draft.uiFontSize, DEFAULT_FONTS.uiFontSize, 12, 17),
      autosave: draft.autosave,
      autosaveDebounceMs: clampNumber(
        draft.autosaveDebounceMs,
        1500,
        100,
        10000,
      ),
      docCacheMaxAgeMs: clampNumber(
        draft.docCacheMaxAgeMs,
        DOC_CONTENT_CACHE_DEFAULTS.maxAgeMs,
        DOC_CONTENT_CACHE_LIMITS.maxAgeMs.min,
        DOC_CONTENT_CACHE_LIMITS.maxAgeMs.max,
      ),
      docCacheMaxEntries: clampNumber(
        draft.docCacheMaxEntries,
        DOC_CONTENT_CACHE_DEFAULTS.maxEntries,
        DOC_CONTENT_CACHE_LIMITS.maxEntries.min,
        DOC_CONTENT_CACHE_LIMITS.maxEntries.max,
      ),
    }
    await api.put('/settings', {
      theme: next.theme,
      ui: {
        custom_theme_color: next.customThemeColor,
        view_font_size: next.viewFontSize,
        ui_font_size: next.uiFontSize,
      },
      editor: {
        autosave: next.autosave,
        autosave_debounce_ms: next.autosaveDebounceMs,
      },
      cache: {
        doc_max_age_ms: next.docCacheMaxAgeMs,
        doc_max_entries: next.docCacheMaxEntries,
      },
    })
    set(next)
    configureDocContentCache({
      maxAgeMs: next.docCacheMaxAgeMs,
      maxEntries: next.docCacheMaxEntries,
    })
    applyThemeToDocument(next.theme, next.customThemeColor)
    applyFontsToDocument({
      viewFontSize: next.viewFontSize,
      uiFontSize: next.uiFontSize,
    })
    cacheAppearance(next.customThemeColor, {
      viewFontSize: next.viewFontSize,
      uiFontSize: next.uiFontSize,
    })
    try {
      localStorage.setItem('local-notes:theme', next.theme)
    } catch {
      // Ignore storage failures.
    }
  },

  load: async () => {
    if (get().loaded) return

    try {
      const data = await api.get<SettingsResponse>('/settings')
      const ui = data.ui ?? {}
      set({
        vaultPath: data.vault_path ?? '',
        theme: data.theme || get().theme,
        customThemeColor: isValidColor(ui.custom_theme_color)
          ? ui.custom_theme_color
          : get().customThemeColor,
        viewFontSize: clampNumber(ui.view_font_size, get().viewFontSize, 13, 20),
        uiFontSize: clampNumber(ui.ui_font_size, get().uiFontSize, 12, 17),
        autosave: data.editor?.autosave ?? true,
        autosaveDebounceMs: data.editor?.autosave_debounce_ms ?? 1500,
        docCacheMaxAgeMs: clampNumber(
          data.cache?.doc_max_age_ms,
          DOC_CONTENT_CACHE_DEFAULTS.maxAgeMs,
          DOC_CONTENT_CACHE_LIMITS.maxAgeMs.min,
          DOC_CONTENT_CACHE_LIMITS.maxAgeMs.max,
        ),
        docCacheMaxEntries: clampNumber(
          data.cache?.doc_max_entries,
          DOC_CONTENT_CACHE_DEFAULTS.maxEntries,
          DOC_CONTENT_CACHE_LIMITS.maxEntries.min,
          DOC_CONTENT_CACHE_LIMITS.maxEntries.max,
        ),
      })
    } catch (error) {
      console.error('Failed to load settings', error)
    }

    const state = get()
    configureDocContentCache({
      maxAgeMs: state.docCacheMaxAgeMs,
      maxEntries: state.docCacheMaxEntries,
    })
    applyThemeToDocument(state.theme, state.customThemeColor)
    applyFontsToDocument({
      viewFontSize: state.viewFontSize,
      uiFontSize: state.uiFontSize,
    })
    cacheAppearance(state.customThemeColor, {
      viewFontSize: state.viewFontSize,
      uiFontSize: state.uiFontSize,
    })
    try {
      localStorage.setItem('local-notes:theme', state.theme)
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
}))
