import { create } from 'zustand'

function sameSet(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const value of a) {
    if (!b.has(value)) return false
  }
  return true
}

interface ActivityUiState {
  selectedNodeIds: Set<string>
  selectedEdgeIds: Set<string>
  setSelection: (nodeIds: Iterable<string>, edgeIds: Iterable<string>) => void
  clearSelection: () => void
}

/** Transient editor UI state that is never persisted or part of undo history. */
export const useActivityUiStore = create<ActivityUiState>((set) => ({
  selectedNodeIds: new Set(),
  selectedEdgeIds: new Set(),

  setSelection: (nodeIds, edgeIds) =>
    set((state) => {
      const nextNodes = new Set(nodeIds)
      const nextEdges = new Set(edgeIds)
      if (
        sameSet(state.selectedNodeIds, nextNodes) &&
        sameSet(state.selectedEdgeIds, nextEdges)
      ) {
        return state
      }
      return { selectedNodeIds: nextNodes, selectedEdgeIds: nextEdges }
    }),

  clearSelection: () =>
    set((state) => {
      if (!state.selectedNodeIds.size && !state.selectedEdgeIds.size) return state
      return { selectedNodeIds: new Set(), selectedEdgeIds: new Set() }
    }),
}))
