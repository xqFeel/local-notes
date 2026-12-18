import { AppShellTemplate } from '@custom-notes/ui'
import { useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { ConfirmHostContainer, NoticeHostContainer } from '@/modules/feedback'
import { useEventsStore } from '@/modules/realtime'
import { useSettingsStore } from '@/modules/settings'
import { AppSidebarContainer } from './AppSidebarContainer'
import { WorkspaceShellProvider } from '../context/WorkspaceShellContext'
import { useSidebarState } from '../hooks/useSidebarState'
import '../workspace.css'

/** Application shell container: connects realtime/settings and mounts routes. */
export function WorkspaceLayout() {
  const sidebar = useSidebarState()
  const location = useLocation()
  const connect = useEventsStore((state) => state.connect)
  const disconnect = useEventsStore((state) => state.disconnect)
  const loadSettings = useSettingsStore((state) => state.load)

  useEffect(() => {
    connect()
    void loadSettings()
    return () => disconnect()
  }, [connect, disconnect, loadSettings])

  const toggleSidebar = sidebar.collapsed ? sidebar.expand : sidebar.collapse
  const isDocumentDetail =
    location.pathname.startsWith('/doc/') && location.pathname !== '/doc/'

  return (
    <AppShellTemplate
      sidebar={<AppSidebarContainer onCollapse={sidebar.collapse} />}
      main={
        <WorkspaceShellProvider
          value={{ sidebarCollapsed: sidebar.collapsed, toggleSidebar }}
        >
          <Outlet />
        </WorkspaceShellProvider>
      }
      overlays={
        <>
          <NoticeHostContainer />
          <ConfirmHostContainer />
        </>
      }
      collapsed={sidebar.collapsed}
      sidebarWidth={sidebar.collapsed ? sidebar.expandedWidth : sidebar.width}
      minSidebarWidth={sidebar.minWidth}
      maxSidebarWidth={sidebar.maxWidth}
      onResizeStart={sidebar.startResize}
      onResizeBy={sidebar.resizeBy}
      onResetWidth={sidebar.resetWidth}
      onExpand={sidebar.expand}
      showExpandButton={!isDocumentDetail}
    />
  )
}
