import {
  APP_EVENT,
  api,
  docPathToUrl,
  normalizeEntryName,
  routePathFromParam,
} from '@custom-notes/shared'
import { PromptDialog } from '@custom-notes/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { notice } from '@/modules/feedback'
import { useEventsStore } from '@/modules/realtime'
import { FileTreeView } from '../components/FileTreeView'
import { TreeNodeContainer } from './TreeNodeContainer'
import type { TreeNode } from '../model/types'
import { useTreeStore } from '../store/treeStore'
import '../tree.css'

type CreateKind = 'folder' | 'doc'

interface CreateDialog {
  kind: CreateKind
  base: string
}

function parentPath(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

function joinPath(base: string, name: string): string {
  return base ? `${base}/${name}` : name
}

function defaultName(kind: CreateKind): string {
  return kind === 'folder' ? '新文件夹' : '未命名'
}

/** Container for the sidebar file tree: data loading, creation and selection. */
export function FileTreeContainer() {
  const navigate = useNavigate()
  const params = useParams()
  const currentPath = routePathFromParam(params['*'])

  const nodes = useTreeStore((state) => state.nodes)
  const loading = useTreeStore((state) => state.loading)
  const loaded = useTreeStore((state) => state.loaded)
  const error = useTreeStore((state) => state.error)
  const load = useTreeStore((state) => state.load)
  const refresh = useTreeStore((state) => state.refresh)

  const version = useEventsStore((state) => state.version)
  const lastEvent = useEventsStore((state) => state.lastEvent)

  const [dialog, setDialog] = useState<CreateDialog | null>(null)
  const [initialName, setInitialName] = useState('')
  const refreshTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!loaded) void load()
  }, [loaded, load])

  useEffect(() => {
    const type = lastEvent?.type
    if (type !== 'file.changed' && type !== 'graph.invalidated') return
    window.clearTimeout(refreshTimer.current)
    refreshTimer.current = window.setTimeout(() => {
      void refresh()
    }, 250)
    return () => window.clearTimeout(refreshTimer.current)
  }, [version, lastEvent, refresh])

  const openCreate = useCallback((kind: CreateKind, node?: TreeNode) => {
    const base = node ? (node.type === 'dir' ? node.path : parentPath(node.path)) : ''
    setDialog({ kind, base })
    setInitialName(defaultName(kind))
  }, [])

  useEffect(() => {
    const handleCreateEvent = () => openCreate('doc')
    window.addEventListener(APP_EVENT.createDoc, handleCreateEvent)
    return () => window.removeEventListener(APP_EVENT.createDoc, handleCreateEvent)
  }, [openCreate])

  function navigateTo(path: string) {
    navigate(docPathToUrl(path))
  }

  function onSelect(node: TreeNode) {
    if (node.type !== 'file') return
    if (node.is_markdown === false) {
      notice.error('当前阶段只支持编辑 Markdown 文件。')
      return
    }
    navigateTo(node.path)
  }

  async function confirmCreate(value: string) {
    const current = dialog
    if (!current) return
    const normalized = normalizeEntryName(value, current.kind)
    if (normalized.error) {
      notice.error(normalized.error)
      return
    }

    const path = joinPath(current.base, normalized.name)
    setDialog(null)

    try {
      if (current.kind === 'folder') {
        await api.post('/folders', { path })
        await refresh()
        return
      }
      await api.post('/files', { path, content: '' })
      await refresh()
      navigateTo(path)
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '创建失败')
    }
  }

  return (
    <>
      <FileTreeView
        error={error}
        loading={loading}
        hasNodes={nodes.length > 0}
        onCreateDoc={() => openCreate('doc')}
        tree={nodes.map((node) => (
          <TreeNodeContainer
            key={node.path}
            node={node}
            selectedPath={currentPath}
            onSelect={onSelect}
            onCreateFolder={(target) => openCreate('folder', target)}
            onAddDoc={(target) => openCreate('doc', target)}
          />
        ))}
      />

      <PromptDialog
        open={Boolean(dialog)}
        title={dialog?.kind === 'folder' ? '新建文件夹' : '新建文档'}
        label={dialog?.kind === 'folder' ? '文件夹名称' : '文档名称'}
        initial={initialName}
        confirmText="创建"
        onConfirm={(value) => void confirmCreate(value)}
        onCancel={() => setDialog(null)}
      />
    </>
  )
}
