import type { DragEvent, ReactNode } from 'react'
import { notice } from '@/modules/feedback'
import {
  ROOT_DROP_TARGET,
  linkedRootDropTarget,
  useTreeDragStore,
  type TreeDragItem,
} from '../store/treeDragStore'
import { linkedGroupsApi, useLinkedGroupsStore } from '@/modules/folder-import'
import type { LinkedGroup, LinkedGroupTreeState } from '@/modules/folder-import'
import { LinkedGroupView } from '../components/LinkedGroupView'

function parentPath(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

export interface LinkedGroupSectionContainerProps {
  group: LinkedGroup
  tree: LinkedGroupTreeState
  open: boolean
  active: boolean
  onToggle: () => void
  onEditPermission: () => void
  onRemove: () => void
  onCreateFolder: () => void
  onAddDoc: () => void
  onAddFlow: () => void
  onDropRoot: (item: TreeDragItem) => void
  children?: ReactNode
}

export function LinkedGroupSectionContainer({
  group,
  tree,
  open,
  active,
  onToggle,
  onEditPermission,
  onRemove,
  onCreateFolder,
  onAddDoc,
  onAddFlow,
  onDropRoot,
  children,
}: LinkedGroupSectionContainerProps) {
  const dropActive = useTreeDragStore(
    (state) => state.target === linkedRootDropTarget(group.id),
  )
  const canAcceptItem = (item: TreeDragItem | null): item is TreeDragItem =>
    Boolean(
      item && item.groupId === group.id && parentPath(item.path) !== '',
    )

  async function copyPath() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(group.path)
      notice.success('已复制路径')
    } catch {
      notice.error('复制路径失败')
    }
  }

  async function reveal() {
    try {
      await linkedGroupsApi.reveal(group.id)
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '打开所在目录失败')
    }
  }

  async function refresh() {
    const ok = await useLinkedGroupsStore.getState().refreshGroup(group.id)
    if (!ok) notice.error('刷新引用组目录失败，已保留上次内容')
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    const state = useTreeDragStore.getState()
    event.stopPropagation()
    if (!canAcceptItem(state.dragging)) {
      if (state.target === ROOT_DROP_TARGET) state.setTarget(null)
      return
    }
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    const key = linkedRootDropTarget(group.id)
    if (state.target !== key) state.setTarget(key)
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    const state = useTreeDragStore.getState()
    if (state.target === linkedRootDropTarget(group.id)) state.setTarget(null)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    const state = useTreeDragStore.getState()
    const item = state.dragging
    event.stopPropagation()
    if (!canAcceptItem(item)) {
      state.reset()
      return
    }
    event.preventDefault()
    state.reset()
    onDropRoot(item)
  }

  return (
    <LinkedGroupView
      group={group}
      tree={tree}
      open={open}
      dropActive={dropActive}
      active={active}
      onToggle={onToggle}
      onCopyPath={() => void copyPath()}
      onReveal={() => void reveal()}
      onRefresh={() => void refresh()}
      onEditPermission={onEditPermission}
      onRemove={onRemove}
      onCreateFolder={onCreateFolder}
      onAddDoc={onAddDoc}
      onAddFlow={onAddFlow}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {children}
    </LinkedGroupView>
  )
}
