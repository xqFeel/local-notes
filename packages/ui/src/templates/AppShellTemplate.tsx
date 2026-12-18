import type { KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { ChevronRightIcon } from '../atoms/icons'

export interface AppShellTemplateProps {
  sidebar: ReactNode
  main: ReactNode
  overlays?: ReactNode
  collapsed: boolean
  sidebarWidth: number
  minSidebarWidth?: number
  maxSidebarWidth?: number
  onResizeStart: (event: PointerEvent<HTMLDivElement>) => void
  onResizeBy?: (delta: number) => void
  onResetWidth: () => void
  onExpand: () => void
  showExpandButton?: boolean
}

/** Top-level application chrome: resizable sidebar slot, main region, portals. */
export function AppShellTemplate({
  sidebar,
  main,
  overlays,
  collapsed,
  sidebarWidth,
  minSidebarWidth = 200,
  maxSidebarWidth = 320,
  onResizeStart,
  onResizeBy,
  onResetWidth,
  onExpand,
  showExpandButton = true,
}: AppShellTemplateProps) {
  function onResizerKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!onResizeBy) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      onResizeBy(-16)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      onResizeBy(16)
    } else if (event.key === 'Home') {
      event.preventDefault()
      onResizeBy(-9999)
    } else if (event.key === 'End') {
      event.preventDefault()
      onResizeBy(9999)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onResetWidth()
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>

      <div
        className={`sidebar-slot${collapsed ? ' collapsed' : ''}`}
        style={{ width: collapsed ? 0 : `${sidebarWidth}px` }}
        aria-hidden={collapsed}
      >
        <div className="sidebar-slot-inner" style={{ width: `${sidebarWidth}px` }}>
          {sidebar}
        </div>
      </div>

      {!collapsed ? (
        <div
          className="sidebar-resizer"
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label="调整目录宽度"
          aria-valuemin={minSidebarWidth}
          aria-valuemax={maxSidebarWidth}
          aria-valuenow={Math.round(sidebarWidth)}
          onPointerDown={onResizeStart}
          onDoubleClick={onResetWidth}
          onKeyDown={onResizerKeyDown}
        />
      ) : null}

      <main className="app-main" id="main-content" tabIndex={-1}>
        {collapsed && showExpandButton ? (
          <button
            className="sidebar-expand"
            type="button"
            aria-label="展开目录"
            title="展开目录"
            onClick={onExpand}
          >
            <ChevronRightIcon />
          </button>
        ) : null}
        <div className="app-content">{main}</div>
      </main>

      {overlays}
    </div>
  )
}
