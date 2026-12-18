import clsx from 'clsx'

export interface ThemeOption {
  id: string
  name: string
  builtin: boolean
}

export interface ThemeSwitcherProps {
  theme: string
  themes: ThemeOption[]
  onChange: (theme: string) => void
}

interface ThemePreview {
  bg: string
  surface: string
  border: string
  accent: string
  text: string
}

const THEME_PREVIEWS: Record<string, ThemePreview> = {
  light: { bg: '#ffffff', surface: '#f7f7f8', border: '#e3e3e6', accent: '#2563eb', text: '#5a626c' },
  dark: { bg: '#1e1e1e', surface: '#2d2d30', border: '#3c3c3c', accent: '#4c9aff', text: '#a0a0a0' },
  'light-yellow': { bg: '#fffaf0', surface: '#fff3d6', border: '#ecd9a3', accent: '#9a5b00', text: '#6a5322' },
  'light-green': { bg: '#f6fdf8', surface: '#e9f8ee', border: '#bfe3ca', accent: '#157347', text: '#3c654e' },
  'light-pink': { bg: '#fff8fb', surface: '#ffedf3', border: '#f4c3d5', accent: '#b42361', text: '#74475a' },
  'light-purple': { bg: '#fbf8ff', surface: '#f2ebff', border: '#d6c2f2', accent: '#7322b8', text: '#594571' },
  'light-blue': { bg: '#f5faff', surface: '#eaf4ff', border: '#bcd8f7', accent: '#1d4ed8', text: '#42607c' },
  'light-red': { bg: '#fff8f7', surface: '#ffedeb', border: '#f3c0b9', accent: '#b42318', text: '#74453f' },
}

const FALLBACK_PREVIEW: ThemePreview = {
  bg: 'var(--bg)',
  surface: 'var(--surface)',
  border: 'var(--border)',
  accent: 'var(--accent)',
  text: 'var(--text-muted)',
}

/** Visual theme picker with live palette swatches. */
export function ThemeSwitcher({ theme, themes, onChange }: ThemeSwitcherProps) {
  return (
    <div className="theme-grid" role="group" aria-label="主题">
      {themes.map((option) => {
        const active = option.id === theme
        const preview = THEME_PREVIEWS[option.id] ?? FALLBACK_PREVIEW
        return (
          <button
            key={option.id}
            type="button"
            className={clsx('theme-option', active && 'active')}
            aria-pressed={active}
            onClick={() => onChange(option.id)}
          >
            <span
              className="theme-preview"
              style={{ background: preview.bg, borderColor: preview.border }}
              aria-hidden="true"
            >
              <span className="theme-preview-sidebar" style={{ background: preview.surface }} />
              <span className="theme-preview-main">
                <span className="theme-preview-line" style={{ background: preview.text }} />
                <span className="theme-preview-pill" style={{ background: preview.accent }} />
              </span>
            </span>
            <span className="theme-option-name">{option.name}</span>
          </button>
        )
      })}
    </div>
  )
}
