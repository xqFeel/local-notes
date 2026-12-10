import { defineStore } from 'pinia'

import { api } from '@/api/client'

export interface TreeNode {
  name: string
  path: string
  type: 'dir' | 'file'
  mtime_ns?: number
  size?: number
  is_markdown?: boolean
  children?: TreeNode[]
}

interface TreeResponse {
  root: string
  nodes: TreeNode[]
}

export const useTreeStore = defineStore('tree', {
  state: () => ({
    nodes: [] as TreeNode[],
    loading: false,
    loaded: false,
    error: '',
  }),
  actions: {
    async load() {
      this.loading = true
      this.error = ''
      try {
        const data = await api.get<TreeResponse>('/tree')
        this.nodes = data.nodes
        this.loaded = true
      } catch (error) {
        this.error = error instanceof Error ? error.message : '加载文件树失败'
      } finally {
        this.loading = false
      }
    },
    async refresh() {
      await this.load()
    },
  },
})
