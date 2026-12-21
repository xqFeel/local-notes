import {
  api,
  docDisplayName,
  docPathToUrl,
  DND_MIME,
  flowDisplayName,
  flowPathToUrl,
  isFlowFileName,
  normalizeEntryName,
  routePathFromParam,
} from '@local-notes/shared'
import { useEffect, useRef, useState } from 'react'
import type { DragEvent, KeyboardEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { confirmAction, notice } from '@/modules/feedback'
import {
  linkedDocUrl,
  linkedFlowUrl,
  linkedGroupsApi,
  useLinkedGroupsStore,
  type LinkedPermission,
} from '@/modules/folder-import'
import { useTreeStore } from '../store/treeStore'
import {
  treeSelectionKey,
  useTreeSelectionStore,
  type BatchDeleteEntry,
} from '../store/treeSelectionStore'
import {
  ROOT_DROP_TARGET,
  dragItemKey,
  useTreeDragStore,
  type TreeDragItem,
} from '../store/treeDragStore'
import type { TreeNode } from '../model/types'
import { TreeNodeView } from '../components/TreeNodeView'

export interface TreeNodeContainerProps {
  node: TreeNode
  groupId?: string
  permission?: LinkedPermission
  selectedPath: string
  onSelect: (node: TreeNode) => void
  onCreateFolder: (node: TreeNode) => void
  onAddDoc: (node: TreeNode) => void
  onAddFlow: (node: TreeNode) => void
  onMoveDrop: (item: TreeDragItem, targetDir: string) => void
  onMoveRequest: (node: TreeNode) => void
  ancestors?: BatchDeleteEntry[]
}

function parentPath(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

function joinPath(base: string, name: string): string {
  return base ? `${base}/${name}` : name
}

function isFlowNode(node: TreeNode): boolean {
  return node.type === 'file' && (node.fileKind === 'flow' || isFlowFileName(node.name))
}

function isValidMoveTarget(targetDir: string, item: TreeDragItem): boolean {
  if (parentPath(item.path) === targetDir) return false
  if (item.type === 'dir' && (targetDir === item.path || targetDir.startsWith(`${item.path}/`))) {
    return false
  }
  return true
}

/** Container for a tree node: expansion, drag move, rename and delete actions. */
export function TreeNodeContainer({
  node,
  groupId,
  permission = 'full',
  selectedPath,
  onSelect,
  onCreateFolder,
  onAddDoc,
  onAddFlow,
  onMoveDrop,
  onMoveRequest,
  ancestors = [],
}: TreeNodeContainerProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams()
  const currentPath = routePathFromParam(params['*'])
  const routeGroupId = location.pathname.startsWith('/linked/') ? params.groupId : undefined
  const sameGroupRoute = groupId ? routeGroupId === groupId : routeGroupId === undefined
  const refresh = useTreeStore((state) => state.refresh)
  const flowNode = isFlowNode(node)
  const isLinked = Boolean(groupId)
  const canManage = !isLinked || permission === 'full'
  const targetKey = dragItemKey(groupId, node.path)
  const selectionKey = treeSelectionKey(groupId, node.path)
  const batchActive = useTreeSelectionStore((state) => state.active)
  const batchSelected = useTreeSelectionStore((state) => Boolean(state.selected[selectionKey]))
  const batchIndeterminate = useTreeSelectionStore((state) => {
    if (!state.active || node.type !== 'dir' || state.selected[selectionKey]) return false
    const stack = [...(node.children ?? [])]
    while (stack.length) {
      const child = stack.pop()
      if (!child) continue
      if (state.selected[treeSelectionKey(groupId, child.path)]) return true
      if (child.type === 'dir' && child.children?.length) stack.push(...child.children)
    }
    return false
  })
  const dragging = useTreeDragStore((state) => {
    const item = state.dragging
    return Boolean(item && dragItemKey(item.groupId, item.path) === targetKey)
  })
  const dropTarget = useTreeDragStore((state) =>
    node.type === 'dir' ? state.target === targetKey : false,
  )

  const [open, setOpen] = useState(node.type === 'dir' && node.path.split('/').length <= 1)
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [busy, setBusy] = useState(false)
  const expandTimerRef = useRef<number | undefined>(undefined)

  function clearExpandTimer() {
    window.clearTimeout(expandTimerRef.current)
    expandTimerRef.current = undefined
  }

  useEffect(() => () => clearExpandTimer(), [])

  useEffect(() => {
    if (!dropTarget) clearExpandTimer()
  }, [dropTarget])

  function toggleBatchSelection() {
    if (!canManage) return
    useTreeSelectionStore.getState().toggleNode({ node, groupId }, ancestors)
  }

  function activate() {
    if (renaming) return
    if (batchActive) {
      toggleBatchSelection()
      return
    }
    if (node.type === 'dir') {
      setOpen((value) => !value)
      return
    }
    onSelect(node)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (renaming || event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      activate()
      return
    }
    if (node.type !== 'dir') return
    if (event.key === 'ArrowRight' && !open) {
      event.preventDefault()
      setOpen(true)
    } else if (event.key === 'ArrowLeft' && open) {
      event.preventDefault()
      setOpen(false)
    }
  }

  function onDragStart(event: DragEvent<HTMLDivElement>) {
    if (renaming || batchActive || !event.dataTransfer || !canManage) {
      event.preventDefault()
      return
    }
    const canDrag = node.type === 'dir' || (node.type === 'file' && (flowNode || node.is_markdown !== false))
    if (!canDrag) {
      event.preventDefault()
      return
    }
    const item: TreeDragItem = {
      path: node.path,
      name: node.name,
      type: node.type,
      fileKind: node.fileKind,
      groupId,
    }
    event.dataTransfer.effectAllowed = 'copyMove'
    event.dataTransfer.setData(DND_MIME.tree, JSON.stringify(item))
    event.dataTransfer.setData('text/plain', node.path)
    if (!isLinked && node.type === 'file' && !flowNode && node.is_markdown !== false) {
      // Vault Markdown files remain draggable into the glossary drawer.
      event.dataTransfer.setData(DND_MIME.doc, JSON.stringify({ path: node.path }))
    }
    useTreeDragStore.getState().setDragging(item)
  }

  function onDragEnd() {
    clearExpandTimer()
    useTreeDragStore.getState().reset()
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    const state = useTreeDragStore.getState()
    // Keep the event away from the root drop zone for every row.
    event.stopPropagation()
    const item = state.dragging
    if (!item || !canManage) {
      if (state.target === ROOT_DROP_TARGET) state.setTarget(null)
      return
    }
    if (node.type !== 'dir') return
    if ((item.groupId ?? '') !== (groupId ?? '') || !isValidMoveTarget(node.path, item)) {
      clearExpandTimer()
      if (state.target === targetKey) state.setTarget(null)
      if (state.target === ROOT_DROP_TARGET) state.setTarget(null)
      return
    }
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    if (state.target !== targetKey) state.setTarget(targetKey)
    if (!open && expandTimerRef.current === undefined) {
      expandTimerRef.current = window.setTimeout(() => {
        expandTimerRef.current = undefined
        setOpen(true)
      }, 500)
    }
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    clearExpandTimer()
    const state = useTreeDragStore.getState()
    if (state.target === targetKey) state.setTarget(null)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    const state = useTreeDragStore.getState()
    const item = state.dragging
    if (!item) return
    event.preventDefault()
    event.stopPropagation()
    clearExpandTimer()
    const targetDir = node.type === 'dir' ? node.path : ''
    const valid =
      canManage &&
      node.type === 'dir' &&
      (item.groupId ?? '') === (groupId ?? '') &&
      isValidMoveTarget(targetDir, item)
    state.reset()
    if (!valid) return
    setOpen(true)
    onMoveDrop(item, targetDir)
  }

  function startRename() {
    if (!canManage) return
    setRenameValue(node.type === 'file' ? docDisplayName(node.name) : node.name)
    setRenaming(true)
  }

  function cancelRename() {
    setRenaming(false)
    setRenameValue('')
  }

  function targetPath(name: string): string {
    const trimmed = name.trim()
    if (!trimmed) return ''
    let fileName = trimmed
    if (node.type === 'file') {
      if (flowNode) {
        fileName = isFlowFileName(trimmed) ? trimmed : `${trimmed}.flow.json`
      } else if (!/\.(md|markdown)$/i.test(trimmed)) {
        fileName = `${trimmed}.md`
      }
    }
    return joinPath(parentPath(node.path), fileName)
  }

  function viewUrl(path: string): string {
    if (isLinked && groupId) {
      const linkedMatch = /^\/linked\/[^/]+\/(flow|doc)(?:\/|$)/.exec(location.pathname)
      const kind = linkedMatch?.[1] ?? 'doc'
      return kind === 'flow' ? linkedFlowUrl(groupId, path) : linkedDocUrl(groupId, path)
    }
    return location.pathname.startsWith('/flow') ? flowPathToUrl(path) : docPathToUrl(path)
  }

  async function refreshCurrentTree() {
    if (isLinked && groupId) {
      await useLinkedGroupsStore.getState().refreshGroup(groupId)
    } else {
      await refresh()
    }
  }

  async function commitRename() {
    if (busy || !renaming) return
    if (!canManage) {
      cancelRename()
      return
    }
    const kind = node.type === 'dir' ? 'folder' : flowNode ? 'flow' : 'doc'
    const normalized = normalizeEntryName(renameValue, kind)
    if (normalized.error) {
      notice.error(normalized.error)
      return
    }
    const name = normalized.name
    if (!name || name === node.name) {
      cancelRename()
      return
    }
    const target = targetPath(name)
    if (!target) {
      cancelRename()
      return
    }

    setBusy(true)
    try {
      if (isLinked && groupId) {
        if (node.type === 'dir') {
          await linkedGroupsApi.renameFolder(groupId, node.path, target)
        } else {
          await linkedGroupsApi.renameFile(groupId, node.path, target)
        }
      } else {
        await api.post(
          node.type === 'dir' ? '/folders/rename' : flowNode ? '/flows/rename' : '/files/rename',
          {
            from: node.path,
            to: target,
          },
        )
      }
      cancelRename()
      await refreshCurrentTree()
      if (sameGroupRoute && currentPath === node.path) {
        navigate(viewUrl(target))
      } else if (
        sameGroupRoute &&
        node.type === 'dir' &&
        currentPath.startsWith(`${node.path}/`)
      ) {
        const next = target + currentPath.slice(node.path.length)
        navigate(viewUrl(next))
      }
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '重命名失败')
    } finally {
      setBusy(false)
    }
  }

  async function deleteItem() {
    if (!canManage) return
    const confirmed = await confirmAction({
      title: '删除',
      message:
        node.type === 'dir'
          ? `删除 ${docDisplayName(node.name)}？${isLinked ? '将直接删除引用组对应外部文件夹中的内容，' : ''}此操作不可撤销。`
          : flowNode
            ? `删除流程 ${flowDisplayName(node.name)}？只删除流程文件，不影响 Markdown 文档。`
            : `删除 ${docDisplayName(node.name)}？此操作不可撤销。`,
      confirmText: '删除',
      danger: true,
    })
    if (!confirmed) return
    setBusy(true)
    try {
      if (isLinked && groupId) {
        if (node.type === 'dir') {
          await linkedGroupsApi.deleteFolder(groupId, node.path)
        } else {
          await linkedGroupsApi.deleteFile(groupId, node.path)
        }
      } else {
        await api.del(
          node.type === 'dir'
            ? `/folders?path=${encodeURIComponent(node.path)}`
            : flowNode
              ? `/flows?path=${encodeURIComponent(node.path)}`
              : `/files?path=${encodeURIComponent(node.path)}`,
        )
      }
      await refreshCurrentTree()
      if (
        sameGroupRoute &&
        (currentPath === node.path ||
          (node.type === 'dir' && currentPath.startsWith(`${node.path}/`)))
      ) {
        navigate('/doc')
      }
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '删除失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <TreeNodeView
      node={node}
      selected={node.type === 'file' && node.path === selectedPath}
      open={open}
      renaming={renaming}
      renameValue={renameValue}
      busy={busy}
      canManage={canManage}
      dragging={dragging}
      dropTarget={dropTarget}
      batchMode={batchActive}
      batchSelected={batchSelected}
      batchIndeterminate={batchIndeterminate}
      onActivate={activate}
      onKeyDown={onKeyDown}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onRenameChange={setRenameValue}
      onRenameCommit={() => void commitRename()}
      onRenameCancel={cancelRename}
      onStartRename={startRename}
      onMoveRequest={() => onMoveRequest(node)}
      onCreateFolder={() => onCreateFolder(node)}
      onAddDoc={() => onAddDoc(node)}
      onAddFlow={() => onAddFlow(node)}
      onDelete={() => void deleteItem()}
      onToggleBatch={toggleBatchSelection}
      onToggleOpen={() => setOpen((value) => !value)}
    >
      {node.type === 'dir' && open && node.children?.length
        ? node.children.map((child) => (
            <TreeNodeContainer
              key={child.path}
              node={child}
              groupId={groupId}
              permission={permission}
              selectedPath={selectedPath}
              onSelect={onSelect}
              onCreateFolder={onCreateFolder}
              onAddDoc={onAddDoc}
              onAddFlow={onAddFlow}
              onMoveDrop={onMoveDrop}
              onMoveRequest={onMoveRequest}
              ancestors={[...ancestors, { node, groupId }]}
            />
          ))
        : null}
    </TreeNodeView>
  )
}
