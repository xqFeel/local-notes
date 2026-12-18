import { APP_EVENT, rememberRecentDoc, routePathFromParam } from '@custom-notes/shared'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { CommandPaletteContainer } from '@/modules/search'
import { FileTreeContainer } from '@/modules/tree'
import { SidebarView } from '../components/SidebarView'

export interface AppSidebarContainerProps {
  onCollapse: () => void
}

/** Container for the sidebar: recent-doc memory and palette state. */
export function AppSidebarContainer({ onCollapse }: AppSidebarContainerProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams()
  const currentPath = routePathFromParam(params['*'])
  const isDocument = location.pathname.startsWith('/doc')
  const isSettings = location.pathname.startsWith('/settings')
  const isFlowTemplates = location.pathname.startsWith('/flow-templates')
  const [paletteOpen, setPaletteOpen] = useState(false)

  useEffect(() => {
    if (isDocument && currentPath) rememberRecentDoc(currentPath)
  }, [isDocument, currentPath])

  return (
    <SidebarView
      isSettings={isSettings}
      isFlowTemplates={isFlowTemplates}
      onGoHome={() => navigate('/doc')}
      onGoSettings={() => navigate('/settings')}
      onGoFlowTemplates={() => navigate('/flow-templates')}
      onCreateFolder={() => window.dispatchEvent(new CustomEvent(APP_EVENT.createFolder))}
      onCreateFlow={() => window.dispatchEvent(new CustomEvent(APP_EVENT.createFlow))}
      onCreateDoc={() => window.dispatchEvent(new CustomEvent(APP_EVENT.createDoc))}
      onCollapse={onCollapse}
      onOpenPalette={() => setPaletteOpen(true)}
      treeSlot={<FileTreeContainer />}
      paletteSlot={
        <CommandPaletteContainer open={paletteOpen} onOpenChange={setPaletteOpen} />
      }
    />
  )
}
