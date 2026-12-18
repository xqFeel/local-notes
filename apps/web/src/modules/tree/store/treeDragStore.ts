import { create } from 'zustand'
import type { TreeNodeKind } from '../model/types'

export const ROOT_DROP_TARGET = '\u0000root'
const LINKED_ROOT_PREFIX = '\u0000linked-root:'

export interface TreeDragItem {
  path: string
  name: string
  type: 'dir' | 'file'
  fileKind?: TreeNodeKind
  groupId?: string
}

export function dragItemKey(groupId: string | undefined, path: string): string {
  return `${groupId ?? ''}\u0000${path}`
}

export function linkedRootDropTarget(groupId: string): string {
  return `${LINKED_ROOT_PREFIX}${groupId}`
}

interface TreeDragState {
  dragging: TreeDragItem | null
  target: string | null
  setDragging: (item: TreeDragItem | null) => void
  setTarget: (target: string | null) => void
  reset: () => void
}

export const useTreeDragStore = create<TreeDragState>((set) => ({
  dragging: null,
  target: null,
  setDragging: (item) => set({ dragging: item, target: null }),
  setTarget: (target) => set({ target }),
  reset: () => set({ dragging: null, target: null }),
}))
