import type { ReactNode } from 'react'
import { Kbd } from '../atoms/controls'
import { SearchIcon } from '../atoms/icons'

export interface SearchFieldProps {
  onClick: () => void
  actions?: ReactNode
  label?: string
  hotkey?: string
}

/** Sidebar quick-search trigger with an optional right-aligned action cluster. */
export function SearchField({
  onClick,
  actions,
  label = '快速搜索',
  hotkey = 'Ctrl K',
}: SearchFieldProps) {
  return (
    <div className="quick-search-row">
      <button className="quick-search" type="button" onClick={onClick}>
        <span className="quick-search-icon" aria-hidden="true">
          <SearchIcon />
        </span>
        <span className="quick-search-label">{label}</span>
        <Kbd>{hotkey}</Kbd>
      </button>
      {actions ? <div className="quick-search-actions">{actions}</div> : null}
    </div>
  )
}
