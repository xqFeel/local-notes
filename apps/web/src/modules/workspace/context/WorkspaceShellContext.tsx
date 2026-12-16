import { createContext, useContext } from 'react'

export interface WorkspaceShellContextValue {
  sidebarCollapsed: boolean
  toggleSidebar: () => void
}

const WorkspaceShellContext = createContext<WorkspaceShellContextValue | null>(null)

export const WorkspaceShellProvider = WorkspaceShellContext.Provider

export function useWorkspaceShell(): WorkspaceShellContextValue {
  const value = useContext(WorkspaceShellContext)
  if (!value) {
    throw new Error('useWorkspaceShell must be used inside WorkspaceLayout')
  }
  return value
}
