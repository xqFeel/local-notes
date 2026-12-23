import { create } from 'zustand'
import type { TreeNode } from '../model/types'

export interface BatchDeleteEntry {
  node: TreeNode
  groupId?: string
}

interface TreeSelectionState {
  active: boolean
  selected: Record<string, BatchDeleteEntry>
  partial: Record<string, boolean>
  start: () => void
  exit: () => void
  toggleNode: (entry: BatchDeleteEntry, ancestors?: BatchDeleteEntry[]) => void
  clear: () => void
}

export function treeSelectionKey(groupId: string | undefined, path: string): string {
  return `${groupId ?? '__vault__'}:${path}`
}

function collectSubtree(node: TreeNode, groupId?: string): BatchDeleteEntry[] {
  const entries: BatchDeleteEntry[] = [{ node, groupId }]
  if (node.type === 'dir') {
    for (const child of node.children ?? []) {
      entries.push(...collectSubtree(child, groupId))
    }
  }
  return entries
}

/** Sidebar tree batch-delete mode state with parent/child selection linkage. */
export const useTreeSelectionStore = create<TreeSelectionState>((set) => ({
  active: false,
  selected: {},
  partial: {},

  start: () => set({ active: true, selected: {}, partial: {} }),
  exit: () => set({ active: false, selected: {}, partial: {} }),

  toggleNode: (entry, ancestors = []) =>
    set((state) => {
      const next = { ...state.selected }
      const nextPartial = { ...state.partial }
      const key = treeSelectionKey(entry.groupId, entry.node.path)
      const willSelect = !next[key]
      const subtree = collectSubtree(entry.node, entry.groupId)

      for (const item of subtree) {
        const itemKey = treeSelectionKey(item.groupId, item.node.path)
        delete nextPartial[itemKey]
        if (willSelect) next[itemKey] = item
        else delete next[itemKey]
      }

      // Recompute ancestor checkboxes and partial states from the closest parent upward.
      for (let index = ancestors.length - 1; index >= 0; index -= 1) {
        const ancestor = ancestors[index]
        const parentKey = treeSelectionKey(ancestor.groupId, ancestor.node.path)
        const children = ancestor.node.children ?? []
        const allSelected =
          children.length > 0 &&
          children.every((child) =>
            Boolean(next[treeSelectionKey(ancestor.groupId, child.path)]),
          )
        if (allSelected) {
          next[parentKey] = ancestor
          delete nextPartial[parentKey]
        } else {
          delete next[parentKey]
          const someSelected = children.some((child) => {
            const childKey = treeSelectionKey(ancestor.groupId, child.path)
            return Boolean(next[childKey]) || Boolean(nextPartial[childKey])
          })
          if (someSelected) nextPartial[parentKey] = true
          else delete nextPartial[parentKey]
        }
      }

      return { selected: next, partial: nextPartial }
    }),

  clear: () => set({ selected: {}, partial: {} }),
}))
