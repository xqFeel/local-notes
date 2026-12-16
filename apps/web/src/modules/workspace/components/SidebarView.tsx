import { BrandLogo, SearchField } from '@custom-notes/ui'
import clsx from 'clsx'
import type { ReactNode } from 'react'

export interface SidebarViewProps {
  isSettings: boolean
  treeSlot: ReactNode
  paletteSlot: ReactNode
  onGoHome: () => void
  onGoSettings: () => void
  onCollapse: () => void
  onOpenPalette: () => void
}

/** Presentational application sidebar shell. */
export function SidebarView({
  isSettings,
  treeSlot,
  paletteSlot,
  onGoHome,
  onGoSettings,
  onCollapse,
  onOpenPalette,
}: SidebarViewProps) {
  return (
    <aside className="app-sidebar">
      <div className="sidebar-top">
        <div className="brand-row">
          <button className="brand-link" type="button" title="返回工作台" onClick={onGoHome}>
            <span className="brand-mark" aria-hidden="true">
              <BrandLogo size={30} />
            </span>
            <span className="brand-name">知笺</span>
          </button>
          <button
            className="sidebar-collapse"
            type="button"
            aria-label="收起目录"
            title="收起目录"
            onClick={onCollapse}
          >
            ‹
          </button>
        </div>

        <SearchField onClick={onOpenPalette} />
      </div>

      <div className="sidebar-tree">{treeSlot}</div>

      <div className="sidebar-bottom">
        <button
          className={clsx('settings-button', isSettings && 'active')}
          type="button"
          onClick={onGoSettings}
        >
          <span className="settings-icon" aria-hidden="true">
            ⚙
          </span>
          设置
        </button>
      </div>

      {paletteSlot}
    </aside>
  )
}
