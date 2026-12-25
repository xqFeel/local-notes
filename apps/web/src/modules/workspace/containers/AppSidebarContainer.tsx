import {
  APP_EVENT,
  api,
  rememberRecentDoc,
  routePathFromParam,
} from '@local-notes/shared'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { notice } from '@/modules/feedback'
import {
  folderImportApi,
  FolderImportDialogContainer,
  useLinkedGroupsStore,
} from '@/modules/folder-import'
import { CommandPaletteContainer } from '@/modules/search'
import {
  BatchDeleteActionContainer,
  FileTreeContainer,
  useTreeSelectionStore,
  useTreeStore,
} from '@/modules/tree'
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
  const batchMode = useTreeSelectionStore((state) => state.active)
  const [importPath, setImportPath] = useState('')
  const treeNodes = useTreeStore((state) => state.nodes)
  const treeLoaded = useTreeStore((state) => state.loaded)
  const groups = useLinkedGroupsStore((state) => state.groups)
  const groupsLoaded = useLinkedGroupsStore((state) => state.loaded)
  const initialState =
    treeLoaded && groupsLoaded && treeNodes.length === 0 && groups.length === 0

  useEffect(() => {
    if (isDocument && currentPath) rememberRecentDoc(currentPath)
  }, [isDocument, currentPath])

  async function openFolderPicker() {
    try {
      const result = await folderImportApi.pickFolder()
      if (result.cancelled) return
      if (result.path) setImportPath(result.path)
    } catch (error) {
      notice.error(
        error instanceof Error ? error.message : '当前环境无法打开系统文件夹选择器',
      )
    }
  }

  async function revealWorkspace() {
    try {
      await api.post('/vault/reveal')
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '打开所在目录失败')
    }
  }

  return (
    <>
      <SidebarView
        isSettings={isSettings}
        isFlowTemplates={isFlowTemplates}
        onGoHome={() => navigate('/doc')}
        onGoSettings={() => navigate('/settings')}
        onGoFlowTemplates={() => navigate('/flow-templates')}
        onOpenFolder={() => void openFolderPicker()}
        onRevealWorkspace={() => void revealWorkspace()}
        onCreateFolder={() => window.dispatchEvent(new CustomEvent(APP_EVENT.createFolder))}
        onCreateFlow={() => window.dispatchEvent(new CustomEvent(APP_EVENT.createFlow))}
        onCreateDoc={() => window.dispatchEvent(new CustomEvent(APP_EVENT.createDoc))}
        onToggleBatchDelete={() => {
          const store = useTreeSelectionStore.getState()
          if (store.active) store.exit()
          else store.start()
        }}
        onOpenGraph={() => navigate('/graph')}
        onCollapse={onCollapse}
        onOpenPalette={() => setPaletteOpen(true)}
        treeSlot={<FileTreeContainer />}
        batchActionSlot={<BatchDeleteActionContainer />}
        batchMode={batchMode}
        initialState={initialState}
        paletteSlot={
          initialState ? null : (
            <CommandPaletteContainer open={paletteOpen} onOpenChange={setPaletteOpen} />
          )
        }
      />
      {importPath ? (
        <FolderImportDialogContainer
          key={importPath}
          path={importPath}
          onClose={() => setImportPath('')}
        />
      ) : null}
    </>
  )
}
