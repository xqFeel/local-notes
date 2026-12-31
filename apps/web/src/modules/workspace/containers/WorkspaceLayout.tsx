import { APP_EVENT } from '@local-notes/shared'
import { AppShellTemplate } from '@local-notes/ui'
import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { ConfirmHostContainer, NoticeHostContainer } from '@/modules/feedback'
import { useEventsStore } from '@/modules/realtime'
import { SettingsContainer, useSettingsStore } from '@/modules/settings'
import { AppSidebarContainer } from './AppSidebarContainer'
import { OnboardingTourContainer } from './OnboardingTourContainer'
import { WorkspaceShellProvider } from '../context/WorkspaceShellContext'
import { useSidebarState } from '../hooks/useSidebarState'
import '../workspace.css'

/** Application shell container: connects realtime/settings and mounts routes. */
export function WorkspaceLayout() {
  const sidebar = useSidebarState()
  const connect = useEventsStore((state) => state.connect)
  const disconnect = useEventsStore((state) => state.disconnect)
  const loadSettings = useSettingsStore((state) => state.load)

  useEffect(() => {
    connect()
    void loadSettings()
    return () => disconnect()
  }, [connect, disconnect, loadSettings])

  const toggleSidebar = sidebar.collapsed ? sidebar.expand : sidebar.collapse

  const sidebarCollapsed = sidebar.collapsed
  const expandSidebar = sidebar.expand
  useEffect(() => {
    const expandForOnboarding = () => {
      if (sidebarCollapsed) expandSidebar()
    }
    window.addEventListener(APP_EVENT.openOnboarding, expandForOnboarding)
    return () => window.removeEventListener(APP_EVENT.openOnboarding, expandForOnboarding)
  }, [sidebarCollapsed, expandSidebar])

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
          <OnboardingTourContainer />
          <SettingsContainer />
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
    />
  )
}
