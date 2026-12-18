import { create } from 'zustand'
import type { TreeNodeKind } from '../model/types'

export const ROOT_DROP_TARGET = '\u0000root'

export interface TreeDragItem {
  path: string
  name: string
  type: 'dir' | 'file'
  fileKind?: TreeNodeKind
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
