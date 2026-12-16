import { VisuallyHidden } from '@custom-notes/ui'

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

/** Presentational theme select. */
export function ThemeSwitcher({ theme, themes, onChange }: ThemeSwitcherProps) {
  return (
    <label className="theme-switcher">
      <VisuallyHidden>主题</VisuallyHidden>
      <select
        value={theme}
        aria-label="主题"
        onChange={(event) => onChange(event.target.value)}
      >
        {themes.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  )
}
