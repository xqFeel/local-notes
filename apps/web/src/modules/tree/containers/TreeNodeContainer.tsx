import {
  api,
  docDisplayName,
  docPathToUrl,
  DND_MIME,
  flowDisplayName,
  flowPathToUrl,
  isFlowFileName,
  loadCachedDocContent,
  normalizeEntryName,
} from '@local-notes/shared'
import type { CachedDocContent } from '@local-notes/shared'
import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent, KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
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
import { copyVaultPath, downloadVaultExport } from '../model/vaultActions'
import {
  hasDirectLockIn,
  isPathLockedBy,
  useLocksStore,
} from '../store/lockStore'
import { TreeNodeView } from '../components/TreeNodeView'
import { TreeExpansionContext } from '../context/TreeExpansionContext'
import { useTreeRouteStore } from '../store/treeRouteStore'

export interface TreeNodeContainerProps {
  node: TreeNode
  groupId?: string
  permission?: LinkedPermission
  onSelect: (node: TreeNode, groupId?: string) => void
  onCreateFolder: (node: TreeNode, groupId?: string) => void
  onAddDoc: (node: TreeNode, groupId?: string) => void
  onAddFlow: (node: TreeNode, groupId?: string) => void
  onMoveDrop: (item: TreeDragItem, targetDir: string) => void
  onMoveRequest: (node: TreeNode, groupId?: string) => void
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

const EMPTY_ANCESTORS: BatchDeleteEntry[] = []

const PREFETCH_DELAY_MS = 180
const PREFETCH_CONCURRENCY = 2
const PREFETCH_MAX_BYTES = 2 * 1024 * 1024

interface PrefetchJob {
  cancelled: boolean
  run: () => Promise<void>
}

const prefetchQueue: PrefetchJob[] = []
let prefetchActive = 0

function pumpPrefetchQueue(): void {
  while (prefetchActive < PREFETCH_CONCURRENCY && prefetchQueue.length > 0) {
    const job = prefetchQueue.shift()
    if (!job || job.cancelled) continue
    prefetchActive += 1
    void job
      .run()
      .catch(() => undefined)
      .finally(() => {
        prefetchActive -= 1
        pumpPrefetchQueue()
      })
  }
}

function enqueuePrefetch(job: PrefetchJob): void {
  prefetchQueue.push(job)
  pumpPrefetchQueue()
}

/** Container for a tree node: expansion, drag move, rename and delete actions. */
export const TreeNodeContainer = memo(function TreeNodeContainer({
  node,
  groupId,
  permission = 'full',
  onSelect,
  onCreateFolder,
  onAddDoc,
  onAddFlow,
  onMoveDrop,
  onMoveRequest,
  ancestors = EMPTY_ANCESTORS,
}: TreeNodeContainerProps) {
  const navigate = useNavigate()
  const refresh = useTreeStore((state) => state.refresh)
  const selected = useTreeRouteStore((state) =>
    node.type === 'file' && state.routeGroupId === groupId && state.currentPath === node.path,
  )
  const flowNode = isFlowNode(node)
  const isLinked = Boolean(groupId)
  const canManage = !isLinked || permission === 'full'
  const directlyLocked = useLocksStore((state) =>
    hasDirectLockIn(state.paths, node.path),
  )
  const locked = useLocksStore((state) =>
    isPathLockedBy(state.paths, state.unlocks, node.path),
  )
  const lockAction: 'lock' | 'unlock' = locked ? 'unlock' : 'lock'
  const canModify = canManage && !locked
  const targetKey = dragItemKey(groupId, node.path)
  const selectionKey = treeSelectionKey(groupId, node.path)
  const placementChain = useContext(TreeExpansionContext)
  const activePath = useTreeRouteStore((state) => state.currentPath)
  const activeGroupId = useTreeRouteStore((state) => state.routeGroupId)
  // One primitive subscription per row: 0 inactive, 1 selected, 2 partial, 3 active-unselected.
  const batchState = useTreeSelectionStore((state) => {
    if (!state.active) return 0
    if (state.selected[selectionKey]) return 1
    if (state.partial[selectionKey]) return 2
    return 3
  })
  const batchActive = batchState !== 0
  const batchSelected = batchState === 1
  const batchIndeterminate = batchState === 2
  const dragging = useTreeDragStore((state) => {
    const item = state.dragging
    return Boolean(item && dragItemKey(item.groupId, item.path) === targetKey)
  })
  const dropTarget = useTreeDragStore((state) =>
    node.type === 'dir' ? state.target === targetKey : false,
  )

  const [open, setOpen] = useState(() => {
    if (node.type !== 'dir' || !placementChain) return false
    if ((placementChain.groupId ?? undefined) !== (groupId ?? undefined)) return false
    return (
      placementChain.path === node.path || placementChain.path.startsWith(`${node.path}/`)
    )
  })
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [busy, setBusy] = useState(false)
  const expandTimerRef = useRef<number | undefined>(undefined)
  const prefetchTimerRef = useRef<number | undefined>(undefined)
  const prefetchJobRef = useRef<PrefetchJob | null>(null)
  const childAncestors = useMemo(
    () => [...ancestors, { node, groupId }],
    [ancestors, node, groupId],
  )

  function clearExpandTimer() {
    window.clearTimeout(expandTimerRef.current)
    expandTimerRef.current = undefined
  }

  const cancelPrefetch = useCallback(() => {
    window.clearTimeout(prefetchTimerRef.current)
    prefetchTimerRef.current = undefined
    if (prefetchJobRef.current) {
      prefetchJobRef.current.cancelled = true
      prefetchJobRef.current = null
    }
  }, [])

  useEffect(() => () => clearExpandTimer(), [])
  useEffect(() => () => cancelPrefetch(), [cancelPrefetch])

  useEffect(() => {
    if (node.type !== 'dir' || !activePath) return
    if ((activeGroupId ?? undefined) !== (groupId ?? undefined)) return
    if (activePath === node.path || activePath.startsWith(`${node.path}/`)) {
      setOpen(true)
    }
  }, [activePath, activeGroupId, groupId, node.path, node.type])

  useEffect(() => {
    if (!dropTarget) clearExpandTimer()
  }, [dropTarget])

  function toggleBatchSelection() {
    if (!canModify) return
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
    onSelect(node, groupId)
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
    if (renaming || batchActive || !event.dataTransfer || !canModify) {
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
    const item = state.dragging
    if (!item) return
    if (!canManage || locked) {
      event.stopPropagation()
      if (state.target === targetKey || state.target === ROOT_DROP_TARGET) {
        state.setTarget(null)
      }
      return
    }
    if (node.type !== 'dir') {
      // Let file rows bubble to the tree container so dropping there can move
      // the item to the root directory.
      if (state.target === targetKey) state.setTarget(null)
      return
    }
    if ((item.groupId ?? '') !== (groupId ?? '') || !isValidMoveTarget(node.path, item)) {
      clearExpandTimer()
      event.stopPropagation()
      if (state.target === targetKey || state.target === ROOT_DROP_TARGET) {
        state.setTarget(null)
      }
      return
    }
    event.preventDefault()
    event.stopPropagation()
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
    clearExpandTimer()
    const targetDir = node.type === 'dir' ? node.path : ''
    const valid =
      canManage &&
      !locked &&
      node.type === 'dir' &&
      (item.groupId ?? '') === (groupId ?? '') &&
      isValidMoveTarget(targetDir, item)
    if (!valid) {
      // File rows and invalid targets let the drop bubble to the root drop zone.
      if (state.target === targetKey) state.setTarget(null)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    state.reset()
    setOpen(true)
    onMoveDrop(item, targetDir)
  }

  function startRename() {
    if (!canModify) return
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
    const route = useTreeRouteStore.getState()
    if (isLinked && groupId) {
      const kind = route.linkedKind ?? 'doc'
      return kind === 'flow' ? linkedFlowUrl(groupId, path) : linkedDocUrl(groupId, path)
    }
    return route.isFlowRoute ? flowPathToUrl(path) : docPathToUrl(path)
  }

  function currentRoute() {
    const route = useTreeRouteStore.getState()
    return {
      currentPath: route.currentPath,
      sameGroupRoute: groupId
        ? route.routeGroupId === groupId
        : route.routeGroupId === undefined,
    }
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
    if (!canModify) {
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
      const { currentPath, sameGroupRoute } = currentRoute()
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
    if (!canModify) return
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
      const { currentPath, sameGroupRoute } = currentRoute()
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

  const revealInFolder = useCallback(() => {
    if (isLinked) return
    void api.post('/assets/reveal', { path: node.path }).catch((error) => {
      notice.error(error instanceof Error ? error.message : '打开所在目录失败')
    })
  }, [isLinked, node.path])

  const copyPath = useCallback(() => {
    void copyVaultPath(node.path)
      .then(() => notice.success('已复制路径'))
      .catch((error) => {
        notice.error(error instanceof Error ? error.message : '复制路径失败')
      })
  }, [node.path])

  const exportItem = useCallback(() => {
    void downloadVaultExport(node.path)
      .then(() => notice.success('导出成功'))
      .catch((error) => {
        notice.error(error instanceof Error ? error.message : '导出失败')
      })
  }, [node.path])

  async function toggleLock() {
    try {
      const state = useLocksStore.getState()
      if (isPathLockedBy(state.paths, state.unlocks, node.path)) {
        await state.unlock(node.path)
        notice.success('已解锁')
      } else {
        await state.lock(node.path)
        notice.success('已上锁')
      }
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '锁定操作失败')
    }
  }

  const prefetch = useCallback(() => {
    cancelPrefetch()
    if (node.type !== 'file' || flowNode || node.is_markdown === false) return
    if (typeof node.size === 'number' && node.size > PREFETCH_MAX_BYTES) return
    const job: PrefetchJob = {
      cancelled: false,
      run: async () => {
        if (job.cancelled) return
        if (isLinked && groupId) {
          await loadCachedDocContent(node.path, groupId, async () => {
            const linked = await linkedGroupsApi.readFile(groupId, node.path)
            if (linked.kind !== 'markdown') throw new Error('文件不是 Markdown 文档')
            return {
              path: linked.path,
              content: linked.content,
              mtime_ns: linked.mtime_ns,
              size: linked.size,
              hash: linked.hash,
            }
          })
          return
        }
        await loadCachedDocContent(
          node.path,
          undefined,
          () =>
            api.get<CachedDocContent>(
              `/files/content?path=${encodeURIComponent(node.path)}`,
            ),
        )
      },
    }
    prefetchJobRef.current = job
    prefetchTimerRef.current = window.setTimeout(() => {
      prefetchTimerRef.current = undefined
      if (job.cancelled) return
      enqueuePrefetch(job)
    }, PREFETCH_DELAY_MS)
  }, [cancelPrefetch, node, flowNode, isLinked, groupId])

  return (
    <TreeNodeView
      node={node}
      selected={selected}
      open={open}
      renaming={renaming}
      renameValue={renameValue}
      busy={busy}
      canManage={canManage}
      locked={locked}
      directlyLocked={directlyLocked}
      lockAction={lockAction}
      showVaultActions={!isLinked}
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
      onMoveRequest={() => onMoveRequest(node, groupId)}
      onReveal={isLinked ? undefined : revealInFolder}
      onCopyPath={isLinked ? undefined : copyPath}
      onExport={isLinked ? undefined : exportItem}
      onToggleLock={isLinked ? undefined : () => void toggleLock()}
      onCreateFolder={() => onCreateFolder(node, groupId)}
      onAddDoc={() => onAddDoc(node, groupId)}
      onAddFlow={() => onAddFlow(node, groupId)}
      onDelete={() => void deleteItem()}
      onToggleBatch={toggleBatchSelection}
      onToggleOpen={() => setOpen((value) => !value)}
      onPrefetch={prefetch}
      onPrefetchEnd={cancelPrefetch}
    >
      {node.type === 'dir' && open && node.children?.length
        ? node.children.map((child) => (
            <TreeNodeContainer
              key={child.path}
              node={child}
              groupId={groupId}
              permission={permission}
              onSelect={onSelect}
              onCreateFolder={onCreateFolder}
              onAddDoc={onAddDoc}
              onAddFlow={onAddFlow}
              onMoveDrop={onMoveDrop}
              onMoveRequest={onMoveRequest}
              ancestors={childAncestors}
            />
          ))
        : null}
    </TreeNodeView>
  )
})
