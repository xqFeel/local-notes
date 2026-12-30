import {
  APP_EVENT,
  api,
  docDisplayName,
  docPathToUrl,
  flowDisplayName,
  flowPathToUrl,
  isFlowFileName,
  normalizeEntryName,
  routePathFromParam,
} from '@local-notes/shared'
import { PromptDialog } from '@local-notes/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { confirmAction, notice } from '@/modules/feedback'
import {
  linkedDocUrl,
  linkedFlowUrl,
  linkedGroupsApi,
  useLinkedGroupsStore,
  type LinkedGroup,
  type LinkedPermission,
} from '@/modules/folder-import'
import { useEventsStore } from '@/modules/realtime'
import { FileTreeView } from '../components/FileTreeView'
import { FlowCreationDialog } from '../components/FlowCreationDialog'
import { TreeExpansionContext } from '../context/TreeExpansionContext'
import { MoveDialog, type MoveDirectoryOption } from '../components/MoveDialog'
import { PermissionDialog } from '../components/PermissionDialog'
import { LinkedGroupSectionContainer } from './LinkedGroupSectionContainer'
import { TreeNodeContainer } from './TreeNodeContainer'
import type { TreeNode } from '../model/types'
import {
  getLastTreeRoute,
  rememberLastTreeRoute,
} from '../store/treeExpansionCache'
import { ROOT_DROP_TARGET, useTreeDragStore, type TreeDragItem } from '../store/treeDragStore'
import { useTreeStore } from '../store/treeStore'
import { useTreeRouteStore } from '../store/treeRouteStore'
import { isPathLockedBy, useLocksStore } from '../store/lockStore'
import '../tree.css'

type CreateKind = 'folder' | 'doc'

interface CreateDialog {
  kind: CreateKind
  base: string
  groupId?: string
}

interface FlowDialogState {
  baseDir: string
  groupId?: string
}

interface MoveNodeState {
  node: TreeNode
  groupId?: string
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

function childNodesAt(nodes: TreeNode[], base: string): TreeNode[] {
  if (!base) return nodes
  for (const node of nodes) {
    if (node.type !== 'dir') continue
    if (node.path === base) return node.children ?? []
    if (base.startsWith(`${node.path}/`)) return childNodesAt(node.children ?? [], base)
  }
  return []
}

function nextAvailableName(name: string, existing: Set<string>): string {
  if (!existing.has(name.toLowerCase())) return name
  const match = /^(.*) \((\d+)\)$/.exec(name)
  const base = match ? match[1] : name
  let index = match ? Number(match[2]) + 1 : 2
  while (existing.has(`${base} (${index})`.toLowerCase())) index += 1
  return `${base} (${index})`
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

function toDragItem(node: TreeNode, groupId?: string): TreeDragItem {
  return { path: node.path, name: node.name, type: node.type, fileKind: node.fileKind, groupId }
}

/** Container for the sidebar file tree: data loading, creation, selection and move. */
export function FileTreeContainer() {
  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams()
  const currentPath = routePathFromParam(params['*'])
  const isLinkedRoute = location.pathname.startsWith('/linked/')
  const routeGroupId = isLinkedRoute ? params.groupId : undefined

  const nodes = useTreeStore((state) => state.nodes)
  const loading = useTreeStore((state) => state.loading)
  const loaded = useTreeStore((state) => state.loaded)
  const error = useTreeStore((state) => state.error)
  const load = useTreeStore((state) => state.load)
  const refresh = useTreeStore((state) => state.refresh)
  const refreshPaths = useTreeStore((state) => state.refreshPaths)
  const lockPaths = useLocksStore((state) => state.paths)
  const lockUnlocks = useLocksStore((state) => state.unlocks)
  const locksLoaded = useLocksStore((state) => state.loaded)

  const groups = useLinkedGroupsStore((state) => state.groups)
  const trees = useLinkedGroupsStore((state) => state.trees)
  const groupsLoaded = useLinkedGroupsStore((state) => state.loaded)
  const groupsError = useLinkedGroupsStore((state) => state.error)
  const loadGroups = useLinkedGroupsStore((state) => state.load)

  const dragging = useTreeDragStore((state) => state.dragging)
  const rootDropActive = useTreeDragStore((state) => state.target === ROOT_DROP_TARGET)
  const canDropRoot = Boolean(dragging && !dragging.groupId && parentPath(dragging.path) !== '')

  const fileChangeVersion = useEventsStore((state) => state.fileChangeVersion)
  const lastFileChanges = useEventsStore((state) => state.lastFileChanges)

  const [dialog, setDialog] = useState<CreateDialog | null>(null)
  const [flowDialog, setFlowDialog] = useState<FlowDialogState | null>(null)
  const [moveNodeState, setMoveNodeState] = useState<MoveNodeState | null>(null)
  const [initialName, setInitialName] = useState('')
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => {
    const initial = new Set<string>()
    if (routeGroupId) initial.add(routeGroupId)
    else if (!currentPath) {
      const lastGroupId = getLastTreeRoute()?.groupId
      if (lastGroupId) initial.add(lastGroupId)
    }
    return initial
  })
  const [permissionState, setPermissionState] = useState<{
    group: LinkedGroup
    busy: boolean
    error: string
  } | null>(null)
  const refreshTimer = useRef<number | undefined>(undefined)
  const pendingRefreshPaths = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!loaded) void load()
  }, [loaded, load])

  useEffect(() => {
    if (!groupsLoaded) void loadGroups()
  }, [groupsLoaded, loadGroups])

  useEffect(() => {
    if (!locksLoaded) void useLocksStore.getState().load()
  }, [locksLoaded])

  useEffect(() => {
    useTreeRouteStore.getState().setRoute({
      currentPath,
      routeGroupId,
      pathname: location.pathname,
    })
    if (currentPath) rememberLastTreeRoute({ groupId: routeGroupId, path: currentPath })
  }, [currentPath, routeGroupId, location.pathname])

  useEffect(() => {
    if (!routeGroupId) return
    setExpandedGroups((previous) => {
      if (previous.has(routeGroupId)) return previous
      const next = new Set(previous)
      next.add(routeGroupId)
      return next
    })
  }, [routeGroupId])

  useEffect(() => {
    if (fileChangeVersion === 0) return
    for (const change of lastFileChanges) pendingRefreshPaths.current.add(change.path)
    window.clearTimeout(refreshTimer.current)
    refreshTimer.current = window.setTimeout(() => {
      const paths = [...pendingRefreshPaths.current]
      pendingRefreshPaths.current.clear()
      if (paths.length > 0) void refreshPaths(paths)
    }, 250)
    return () => window.clearTimeout(refreshTimer.current)
  }, [fileChangeVersion, lastFileChanges, refreshPaths])

  useEffect(() => {
    const handleRefresh = () => {
      void refresh()
    }
    window.addEventListener(APP_EVENT.treeRefresh, handleRefresh)
    return () => window.removeEventListener(APP_EVENT.treeRefresh, handleRefresh)
  }, [refresh])

  const openCreate = useCallback((kind: CreateKind, node?: TreeNode, groupId?: string) => {
    const base = node ? (node.type === 'dir' ? node.path : parentPath(node.path)) : ''
    const sourceNodes = groupId
      ? ((useLinkedGroupsStore.getState().trees[groupId]?.nodes ?? []) as TreeNode[])
      : useTreeStore.getState().nodes
    const existingNames = new Set(
      childNodesAt(sourceNodes, base).map((item) => item.name.toLowerCase()),
    )
    setDialog({ kind, base, groupId })
    setInitialName(
      kind === 'folder'
        ? nextAvailableName(defaultName(kind), existingNames)
        : defaultName(kind),
    )
  }, [])

  const openCreateFlow = useCallback((node?: TreeNode, groupId?: string) => {
    const base = node ? (node.type === 'dir' ? node.path : parentPath(node.path)) : ''
    setFlowDialog({ baseDir: base, groupId })
  }, [])

  const openMoveRequest = useCallback((node: TreeNode, groupId?: string) => {
    setMoveNodeState({ node, groupId })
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

  const onSelect = useCallback(
    (node: TreeNode, groupId?: string) => {
      if (node.type !== 'file') return
      if (node.fileKind === 'flow' || isFlowFileName(node.name)) {
        navigate(groupId ? linkedFlowUrl(groupId, node.path) : flowPathToUrl(node.path))
        return
      }
      if (node.is_markdown === false) {
        notice.error('当前阶段只支持编辑 Markdown 文档和流程文件。')
        return
      }
      navigate(groupId ? linkedDocUrl(groupId, node.path) : docPathToUrl(node.path))
    },
    [navigate],
  )

  const handleCreateFolderFor = useCallback(
    (target: TreeNode, groupId?: string) => openCreate('folder', target, groupId),
    [openCreate],
  )
  const handleAddDocFor = useCallback(
    (target: TreeNode, groupId?: string) => openCreate('doc', target, groupId),
    [openCreate],
  )
  const handleAddFlowFor = useCallback(
    (target: TreeNode, groupId?: string) => openCreateFlow(target, groupId),
    [openCreateFlow],
  )
  const handleMoveRequestFor = useCallback(
    (node: TreeNode, groupId?: string) => openMoveRequest(node, groupId),
    [openMoveRequest],
  )

  const moveNode = useCallback(
    async (item: TreeDragItem, targetDir: string, skipConfirm = false) => {
      const groupId = item.groupId
      const isLinked = Boolean(groupId)
      const from = item.path
      const to = joinPath(targetDir, item.name)
      if (!isValidMoveTarget(targetDir, item)) return
      const flowItem =
        item.type === 'file' && (item.fileKind === 'flow' || isFlowFileName(item.name))
      const label = flowItem ? flowDisplayName(item.name) : docDisplayName(item.name)
      const targetLabel = targetDir
        ? `“${targetDir}”`
        : isLinked
          ? '引用组根目录'
          : '根目录'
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
        if (isLinked && groupId) {
          if (item.type === 'dir') {
            await linkedGroupsApi.renameFolder(groupId, from, to)
          } else {
            await linkedGroupsApi.renameFile(groupId, from, to)
          }
          await useLinkedGroupsStore.getState().refreshGroup(groupId)
        } else if (item.type === 'dir') {
          await api.post('/folders/rename', { from, to })
          await refresh()
        } else if (flowItem) {
          await api.post('/flows/rename', { from, to })
          await refresh()
        } else {
          await api.post('/files/rename', { from, to })
          await refresh()
        }

        const route = useTreeRouteStore.getState()
        const sameScope = isLinked
          ? route.routeGroupId === groupId
          : route.routeGroupId === undefined
        if (!sameScope) return
        const routePathFor = (targetPath: string) => {
          if (isLinked && groupId) {
            return route.linkedKind === 'flow'
              ? linkedFlowUrl(groupId, targetPath)
              : linkedDocUrl(groupId, targetPath)
          }
          return route.isFlowRoute
            ? flowPathToUrl(targetPath)
            : docPathToUrl(targetPath)
        }
        if (route.currentPath === from) {
          navigate(routePathFor(to))
        } else if (item.type === 'dir' && route.currentPath.startsWith(`${from}/`)) {
          navigate(routePathFor(to + route.currentPath.slice(from.length)))
        }
      } catch (moveError) {
        notice.error(moveError instanceof Error ? moveError.message : '移动失败')
      }
    },
    [navigate, refresh],
  )

  const handleMoveDrop = useCallback(
    (item: TreeDragItem, targetDir: string) => {
      void moveNode(item, targetDir)
    },
    [moveNode],
  )

  const sourceNodesForMove = moveNodeState
    ? moveNodeState.groupId
      ? trees[moveNodeState.groupId]?.nodes ?? []
      : nodes
    : []
  const moveDialogOptions = moveNodeState
    ? [
        ...(parentPath(moveNodeState.node.path) !== ''
          ? [
              {
                path: '',
                label: moveNodeState.groupId ? '引用组根目录' : '根目录',
              } satisfies MoveDirectoryOption,
            ]
          : []),
        ...collectDirectories(sourceNodesForMove as TreeNode[]).filter(
          (option) =>
            !isPathLockedBy(lockPaths, lockUnlocks, option.path) &&
            isValidMoveTarget(
              option.path,
              toDragItem(moveNodeState.node, moveNodeState.groupId),
            ),
        ),
      ]
    : []

  function rootDropCandidate(): TreeDragItem | null {
    const item = useTreeDragStore.getState().dragging
    if (!item || item.groupId || parentPath(item.path) === '') return null
    return item
  }

  function onRootDragOver(event: DragEvent<HTMLDivElement>) {
    const item = rootDropCandidate()
    if (!item) return
    event.preventDefault()
    event.stopPropagation()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    if (useTreeDragStore.getState().target !== ROOT_DROP_TARGET) {
      useTreeDragStore.getState().setTarget(ROOT_DROP_TARGET)
    }
  }

  function onRootDragLeave(event: DragEvent<HTMLDivElement>) {
    const next = event.relatedTarget
    // During an active HTML5 drag Chrome often reports relatedTarget as null;
    // only clear when the pointer actually moved to a node outside the tree.
    if (!(next instanceof Node)) return
    if (event.currentTarget.contains(next)) return
    const state = useTreeDragStore.getState()
    if (state.target === ROOT_DROP_TARGET) state.setTarget(null)
  }

  function onRootDrop(event: DragEvent<HTMLDivElement>) {
    const item = rootDropCandidate()
    if (!item) return
    event.preventDefault()
    event.stopPropagation()
    useTreeDragStore.getState().reset()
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
      if (current.groupId) {
        const groupId = current.groupId
        if (current.kind === 'folder') {
          const result = await linkedGroupsApi.createFolder(groupId, path)
          if (result.path && result.path !== path) {
            notice.info(`已存在同名目录，已创建为 ${result.path}`)
          }
          await useLinkedGroupsStore.getState().refreshGroup(groupId)
          return
        }
        await linkedGroupsApi.createFile(groupId, path, '')
        await useLinkedGroupsStore.getState().refreshGroup(groupId)
        navigate(linkedDocUrl(groupId, path))
        return
      }
      if (current.kind === 'folder') {
        const result = await api.post<{ path?: string }>('/folders', { path })
        if (result.path && result.path !== path) {
          notice.info(`已存在同名目录，已创建为 ${result.path}`)
        }
        await refresh()
        return
      }
      await api.post('/files', { path, content: '' })
      await refresh()
      navigate(docPathToUrl(path))
    } catch (createError) {
      notice.error(createError instanceof Error ? createError.message : '创建失败')
    }
  }

  async function confirmPermission(permission: LinkedPermission) {
    const state = permissionState
    if (!state) return
    setPermissionState({ ...state, busy: true, error: '' })
    try {
      await useLinkedGroupsStore.getState().updatePermission(state.group.id, permission)
      notice.success('已更新引用组权限')
      setPermissionState(null)
    } catch (error) {
      setPermissionState({
        ...state,
        busy: false,
        error: error instanceof Error ? error.message : '修改权限失败',
      })
    }
  }

  async function removeGroup(group: LinkedGroup) {
    const confirmed = await confirmAction({
      title: '移除引用组',
      message: `移除对“${group.path}”的引用？只删除引用记录，不会删除外部文件夹及其内容。`,
      confirmText: '移除',
      danger: true,
    })
    if (!confirmed) return
    try {
      await useLinkedGroupsStore.getState().removeGroup(group.id)
      notice.success('已移除引用组')
      if (routeGroupId === group.id) navigate('/doc')
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '移除引用组失败')
    }
  }

  function toggleGroup(groupId: string) {
    setExpandedGroups((previous) => {
      const next = new Set(previous)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })
  }

  const hasNodes = nodes.length > 0 || groups.length > 0
  const placementChain = currentPath
    ? { groupId: routeGroupId, path: currentPath }
    : getLastTreeRoute()

  return (
    <>
      <TreeExpansionContext.Provider value={placementChain}>
        <FileTreeView
          error={error || groupsError}
        loading={loading && !groupsLoaded}
        hasNodes={hasNodes}
        dragging={canDropRoot}
        rootDropActive={rootDropActive}
        onRootDragOver={onRootDragOver}
        onRootDragLeave={onRootDragLeave}
        onRootDrop={onRootDrop}
        tree={
          <>
            {nodes.map((node) => (
              <TreeNodeContainer
                key={`vault:${node.path}`}
                node={node}
                permission="full"
                onSelect={onSelect}
                onCreateFolder={handleCreateFolderFor}
                onAddDoc={handleAddDocFor}
                onAddFlow={handleAddFlowFor}
                onMoveDrop={handleMoveDrop}
                onMoveRequest={handleMoveRequestFor}
              />
            ))}
            {groups.map((group) => {
              const tree = trees[group.id]
              const open = expandedGroups.has(group.id)
              const groupTree = tree ?? {
                nodes: [],
                status: group.status ?? 'ok',
                loading: true,
                error: '',
              }
              const active = routeGroupId === group.id
              return (
                <LinkedGroupSectionContainer
                  key={group.id}
                  group={group}
                  tree={groupTree}
                  open={open}
                  active={active}
                  onToggle={() => toggleGroup(group.id)}
                  onEditPermission={() =>
                    setPermissionState({ group, busy: false, error: '' })
                  }
                  onRemove={() => void removeGroup(group)}
                  onCreateFolder={() => openCreate('folder', undefined, group.id)}
                  onAddDoc={() => openCreate('doc', undefined, group.id)}
                  onAddFlow={() => openCreateFlow(undefined, group.id)}
                  onDropRoot={(item) => void moveNode(item, '')}
                >
                  {open && groupTree.status === 'ok'
                    ? groupTree.nodes.map((child) => (
                        <TreeNodeContainer
                          key={`${group.id}:${child.path}`}
                          node={child as TreeNode}
                          groupId={group.id}
                          permission={group.permission}
                          onSelect={onSelect}
                          onCreateFolder={handleCreateFolderFor}
                          onAddDoc={handleAddDocFor}
                          onAddFlow={handleAddFlowFor}
                          onMoveDrop={handleMoveDrop}
                          onMoveRequest={handleMoveRequestFor}
                        />
                      ))
                    : null}
                </LinkedGroupSectionContainer>
              )
            })}
          </>
        }
        />
      </TreeExpansionContext.Provider>

      <PromptDialog
        open={Boolean(dialog)}
        title={dialog?.kind === 'folder' ? '新建文件夹' : '新建文档'}
        label={dialog?.kind === 'folder' ? '文件夹名称' : '文档名称'}
        initial={initialName}
        confirmText="创建"
        onConfirm={(value) => void confirmCreate(value)}
        onCancel={() => setDialog(null)}
      />

      {flowDialog ? (
        <FlowCreationDialog
          open
          baseDir={flowDialog.baseDir}
          groupId={flowDialog.groupId}
          onCancel={() => setFlowDialog(null)}
          onCreated={(path) => {
            const groupId = flowDialog.groupId
            setFlowDialog(null)
            if (groupId) {
              void useLinkedGroupsStore.getState().refreshGroup(groupId)
              navigate(linkedFlowUrl(groupId, path))
            } else {
              void refresh()
              navigate(flowPathToUrl(path))
            }
          }}
        />
      ) : null}

      <MoveDialog
        open={Boolean(moveNodeState)}
        nodeName={
          moveNodeState
            ? moveNodeState.node.fileKind === 'flow' ||
              isFlowFileName(moveNodeState.node.name)
              ? flowDisplayName(moveNodeState.node.name)
              : docDisplayName(moveNodeState.node.name)
            : ''
        }
        options={moveDialogOptions}
        onCancel={() => setMoveNodeState(null)}
        onConfirm={(targetDir) => {
          const state = moveNodeState
          setMoveNodeState(null)
          if (state) void moveNode(toDragItem(state.node, state.groupId), targetDir, true)
        }}
      />

      <PermissionDialog
        group={permissionState?.group ?? null}
        busy={permissionState?.busy}
        error={permissionState?.error}
        onCancel={() => {
          if (!permissionState?.busy) setPermissionState(null)
        }}
        onConfirm={(permission) => void confirmPermission(permission)}
      />
    </>
  )
}
