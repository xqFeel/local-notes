import clsx from 'clsx'
import type { ReactNode } from 'react'
import { Kbd } from '../atoms/controls'
import { SearchIcon } from '../atoms/icons'

export interface SearchFieldProps {
  onClick: () => void
  actions?: ReactNode
  label?: string
  hotkey?: string
  disabled?: boolean
}

/** Sidebar quick-search trigger with an optional right-aligned action cluster. */
export function SearchField({
  onClick,
  actions,
  label = '快速搜索',
  hotkey = 'Ctrl K',
  disabled = false,
}: SearchFieldProps) {
  return (
    <div className="quick-search-row">
      <button
        className={clsx('quick-search', disabled && 'is-disabled')}
        type="button"
        aria-disabled={disabled || undefined}
        onClick={disabled ? undefined : onClick}
      >
        <span className="quick-search-icon" aria-hidden="true">
          <SearchIcon />
        </span>
        <span className="quick-search-label">{label}</span>
        {disabled ? null : <Kbd>{hotkey}</Kbd>}
      </button>
      {actions ? <div className="quick-search-actions">{actions}</div> : null}
    </div>
  )
}
