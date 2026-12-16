import type { PointerEvent, ReactNode } from 'react'

export interface AppShellTemplateProps {
  sidebar: ReactNode
  main: ReactNode
  overlays?: ReactNode
  collapsed: boolean
  sidebarWidth: number
  onResizeStart: (event: PointerEvent<HTMLDivElement>) => void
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
  onResizeStart,
  onResetWidth,
  onExpand,
  showExpandButton = true,
}: AppShellTemplateProps) {
  return (
    <div className="app-shell">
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
          aria-orientation="vertical"
          aria-label="调整目录宽度"
          onPointerDown={onResizeStart}
          onDoubleClick={onResetWidth}
        />
      ) : null}

      <main className="app-main">
        {collapsed && showExpandButton ? (
          <button
            className="sidebar-expand"
            type="button"
            aria-label="展开目录"
            title="展开目录"
            onClick={onExpand}
          >
            ›
          </button>
        ) : null}
        <div className="app-content">{main}</div>
      </main>

      {overlays}
    </div>
  )
}
