import { api } from '@custom-notes/shared'
import { create } from 'zustand'
import type { TreeNode, TreeResponse } from '../model/types'

interface TreeState {
  nodes: TreeNode[]
  loading: boolean
  loaded: boolean
  error: string
  load: () => Promise<void>
  refresh: () => Promise<void>
}

export const useTreeStore = create<TreeState>((set) => ({
  nodes: [],
  loading: false,
  loaded: false,
  error: '',

  load: async () => {
    set({ loading: true, error: '' })
    try {
      const data = await api.get<TreeResponse>('/tree')
      set({ nodes: data.nodes, loaded: true })
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : '加载文件树失败',
      })
    } finally {
      set({ loading: false })
    }
  },

  refresh: async () => {
    await useTreeStore.getState().load()
  },
}))
