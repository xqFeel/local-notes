import {
  APP_EVENT,
  api,
  docPathToUrl,
  flowDisplayName,
  flowPathToUrl,
  isFlowFileName,
  normalizeEntryName,
  routePathFromParam,
} from '@custom-notes/shared'
import { PromptDialog } from '@custom-notes/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { confirmAction, notice } from '@/modules/feedback'
import { FlowCreationDialogContainer } from '@/modules/flow-templates'
import { useEventsStore } from '@/modules/realtime'
import { FileTreeView } from '../components/FileTreeView'
import { MoveDialog, type MoveDirectoryOption } from '../components/MoveDialog'
import { TreeNodeContainer } from './TreeNodeContainer'
import type { TreeNode } from '../model/types'
import { ROOT_DROP_TARGET, useTreeDragStore, type TreeDragItem } from '../store/treeDragStore'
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

function isValidMoveTarget(targetDir: string, item: TreeDragItem): boolean {
  if (parentPath(item.path) === targetDir) return false
  if (item.type === 'dir' && (targetDir === item.path || targetDir.startsWith(`${item.path}/`))) {
    return false
  }
  return true
}

function collectDirectories(nodes: TreeNode[], out: MoveDirectoryOption[] = []): MoveDirectoryOption[] {
  for (const node of nodes) {
    if (node.type !== 'dir') continue
    out.push({ path: node.path, label: node.path })
    if (node.children) collectDirectories(node.children, out)
  }
  return out
}

function toDragItem(node: TreeNode): TreeDragItem {
  return { path: node.path, name: node.name, type: node.type, fileKind: node.fileKind }
}

/** Container for the sidebar file tree: data loading, creation, selection and move. */
export function FileTreeContainer() {
  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams()
  const currentPath = routePathFromParam(params['*'])

  const nodes = useTreeStore((state) => state.nodes)
  const loading = useTreeStore((state) => state.loading)
  const loaded = useTreeStore((state) => state.loaded)
  const error = useTreeStore((state) => state.error)
  const load = useTreeStore((state) => state.load)
  const refresh = useTreeStore((state) => state.refresh)
  const dragging = useTreeDragStore((state) => state.dragging)
  const rootDropActive = useTreeDragStore((state) => state.target === ROOT_DROP_TARGET)
  const canDropRoot = Boolean(dragging && parentPath(dragging.path) !== '')

  const version = useEventsStore((state) => state.version)
  const lastEvent = useEventsStore((state) => state.lastEvent)

  const [dialog, setDialog] = useState<CreateDialog | null>(null)
  const [flowDialog, setFlowDialog] = useState<{ baseDir: string } | null>(null)
  const [moveNodeState, setMoveNodeState] = useState<TreeNode | null>(null)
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

  useEffect(() => {
    const handleRefresh = () => {
      void refresh()
    }
    window.addEventListener(APP_EVENT.treeRefresh, handleRefresh)
    return () => window.removeEventListener(APP_EVENT.treeRefresh, handleRefresh)
  }, [refresh])

  const openCreate = useCallback((kind: CreateKind, node?: TreeNode) => {
    const base = node ? (node.type === 'dir' ? node.path : parentPath(node.path)) : ''
    setDialog({ kind, base })
    setInitialName(defaultName(kind))
  }, [])

  const openCreateFlow = useCallback((node?: TreeNode) => {
    const base = node ? (node.type === 'dir' ? node.path : parentPath(node.path)) : ''
    setFlowDialog({ baseDir: base })
  }, [])

  const openMoveRequest = useCallback((node: TreeNode) => {
    setMoveNodeState(node)
  }, [])

  useEffect(() => {
    const handleDoc = () => openCreate('doc')
    const handleFolder = () => openCreate('folder')
    const handleFlow = () => openCreateFlow()
    window.addEventListener(APP_EVENT.createDoc, handleDoc)
    window.addEventListener(APP_EVENT.createFolder, handleFolder)
    window.addEventListener(APP_EVENT.createFlow, handleFlow)
    return () => {
      window.removeEventListener(APP_EVENT.createDoc, handleDoc)
      window.removeEventListener(APP_EVENT.createFolder, handleFolder)
      window.removeEventListener(APP_EVENT.createFlow, handleFlow)
    }
  }, [openCreate, openCreateFlow])

  function navigateTo(path: string) {
    navigate(docPathToUrl(path))
  }

  const onSelect = useCallback(
    (node: TreeNode) => {
      if (node.type !== 'file') return
      if (node.fileKind === 'flow' || isFlowFileName(node.name)) {
        navigate(flowPathToUrl(node.path))
        return
      }
      if (node.is_markdown === false) {
        notice.error('当前阶段只支持编辑 Markdown 文档和流程文件。')
        return
      }
      navigate(docPathToUrl(node.path))
    },
    [navigate],
  )

  const handleCreateFolderFor = useCallback(
    (target: TreeNode) => openCreate('folder', target),
    [openCreate],
  )
  const handleAddDocFor = useCallback(
    (target: TreeNode) => openCreate('doc', target),
    [openCreate],
  )
  const handleAddFlowFor = useCallback(
    (target: TreeNode) => openCreateFlow(target),
    [openCreateFlow],
  )

  const moveNode = useCallback(
    async (item: TreeDragItem, targetDir: string, skipConfirm = false) => {
      const from = item.path
      const to = joinPath(targetDir, item.name)
      if (!isValidMoveTarget(targetDir, item)) return
      const flowItem =
        item.type === 'file' && (item.fileKind === 'flow' || isFlowFileName(item.name))
      const label = flowItem ? flowDisplayName(item.name) : item.name
      const targetLabel = targetDir ? `“${targetDir}”` : '根目录'
      if (!skipConfirm) {
        const confirmed = await confirmAction({
          title: '移动',
          message:
            item.type === 'dir'
              ? `将文件夹“${label}”移动到${targetLabel}？`
              : `将“${label}”移动到${targetLabel}？`,
          confirmText: '移动',
        })
        if (!confirmed) return
      }
      try {
        if (item.type === 'dir') {
          await api.post('/folders/rename', { from, to })
        } else if (flowItem) {
          await api.post('/flows/rename', { from, to })
        } else {
          await api.post('/files/rename', { from, to })
        }
        await refresh()
        const routeFor = location.pathname.startsWith('/flow') ? flowPathToUrl : docPathToUrl
        if (currentPath === from) {
          navigate(routeFor(to))
        } else if (item.type === 'dir' && currentPath.startsWith(`${from}/`)) {
          navigate(routeFor(to + currentPath.slice(from.length)))
        }
      } catch (moveError) {
        notice.error(moveError instanceof Error ? moveError.message : '移动失败')
      }
    },
    [currentPath, location.pathname, navigate, refresh],
  )

  const handleMoveDrop = useCallback(
    (item: TreeDragItem, targetDir: string) => {
      void moveNode(item, targetDir)
    },
    [moveNode],
  )

  const moveDialogOptions = moveNodeState
    ? [
        ...(parentPath(moveNodeState.path) !== ''
          ? [{ path: '', label: '根目录' } satisfies MoveDirectoryOption]
          : []),
        ...collectDirectories(nodes).filter((option) =>
          isValidMoveTarget(option.path, toDragItem(moveNodeState)),
        ),
      ]
    : []

  function onRootDragOver(event: DragEvent<HTMLDivElement>) {
    if (!dragging) return
    if (parentPath(dragging.path) === '') return
    event.preventDefault()
    event.stopPropagation()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    if (useTreeDragStore.getState().target !== ROOT_DROP_TARGET) {
      useTreeDragStore.getState().setTarget(ROOT_DROP_TARGET)
    }
  }

  function onRootDragLeave(event: DragEvent<HTMLDivElement>) {
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    const state = useTreeDragStore.getState()
    if (state.target === ROOT_DROP_TARGET) state.setTarget(null)
  }

  function onRootDrop(event: DragEvent<HTMLDivElement>) {
    if (!dragging) return
    event.preventDefault()
    event.stopPropagation()
    const item = dragging
    useTreeDragStore.getState().reset()
    if (parentPath(item.path) === '') return
    void moveNode(item, '')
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
    } catch (createError) {
      notice.error(createError instanceof Error ? createError.message : '创建失败')
    }
  }

  return (
    <>
      <FileTreeView
        error={error}
        loading={loading}
        hasNodes={nodes.length > 0}
        onCreateDoc={() => openCreate('doc')}
        dragging={canDropRoot}
        rootDropActive={rootDropActive}
        onRootDragOver={onRootDragOver}
        onRootDragLeave={onRootDragLeave}
        onRootDrop={onRootDrop}
        tree={nodes.map((node) => (
          <TreeNodeContainer
            key={node.path}
            node={node}
            selectedPath={currentPath}
            onSelect={onSelect}
            onCreateFolder={handleCreateFolderFor}
            onAddDoc={handleAddDocFor}
            onAddFlow={handleAddFlowFor}
            onMoveDrop={handleMoveDrop}
            onMoveRequest={openMoveRequest}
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

      <FlowCreationDialogContainer
        open={Boolean(flowDialog)}
        baseDir={flowDialog?.baseDir ?? ''}
        onCancel={() => setFlowDialog(null)}
        onCreated={(path) => {
          setFlowDialog(null)
          void refresh()
          navigate(flowPathToUrl(path))
        }}
      />

      <MoveDialog
        open={Boolean(moveNodeState)}
        nodeName={
          moveNodeState
            ? moveNodeState.fileKind === 'flow' || isFlowFileName(moveNodeState.name)
              ? flowDisplayName(moveNodeState.name)
              : moveNodeState.name
            : ''
        }
        options={moveDialogOptions}
        onCancel={() => setMoveNodeState(null)}
        onConfirm={(targetDir) => {
          const node = moveNodeState
          setMoveNodeState(null)
          if (node) void moveNode(toDragItem(node), targetDir, true)
        }}
      />
    </>
  )
}
