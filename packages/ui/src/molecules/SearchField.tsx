import { Kbd } from '../atoms/controls'
import { MoreIcon, SearchIcon } from '../atoms/icons'

export interface SearchFieldProps {
  onClick: () => void
  onMore?: () => void
  label?: string
  hotkey?: string
  moreLabel?: string
}

/** Sidebar quick-search trigger: opens the command palette. */
export function SearchField({
  onClick,
  onMore,
  label = '快速搜索',
  hotkey = 'Ctrl K',
  moreLabel = '更多操作',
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
      <button
        className="quick-more"
        type="button"
        aria-label={moreLabel}
        title={moreLabel}
        onClick={onMore}
      >
        <MoreIcon />
      </button>
    </div>
  )
}
