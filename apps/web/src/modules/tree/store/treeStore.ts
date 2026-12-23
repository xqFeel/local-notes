import { api } from '@local-notes/shared'
import { create } from 'zustand'
import type { TreeNode, TreeResponse } from '../model/types'

interface TreeState {
  nodes: TreeNode[]
  loading: boolean
  loaded: boolean
  error: string
  load: () => Promise<void>
  refresh: () => Promise<void>
  refreshPaths: (paths: string[]) => Promise<void>
}

let inflight: Promise<void> | null = null
let reloadQueued = false
let treeQueue: Promise<void> = Promise.resolve()

/** Serialize full loads and incremental merges so an older snapshot cannot overwrite newer data. */
function enqueueTreeWork(work: () => Promise<void>): Promise<void> {
  const run = treeQueue.then(work, work)
  treeQueue = run.catch(() => undefined)
  return run
}

/** Merge direct children from the server into an existing directory level. */
function mergeChildren(existing: TreeNode[], fetched: TreeNode[]): TreeNode[] | null {
  const existingByPath = new Map(existing.map((node) => [node.path, node]))
  const merged: TreeNode[] = []
  for (const child of fetched) {
    if (child.type === 'dir') {
      const previous = existingByPath.get(child.path)
      if (!previous || previous.type !== 'dir') return null
      merged.push({ ...child, children: previous.children ?? [] })
    } else {
      merged.push(child)
    }
  }
  return merged
}

function replaceDirectoryChildren(
  nodes: TreeNode[],
  directoryPath: string,
  fetched: TreeNode[],
): TreeNode[] | null {
  let found = false
  const next: TreeNode[] = []
  for (const node of nodes) {
    if (node.type !== 'dir') {
      next.push(node)
      continue
    }
    if (node.path === directoryPath) {
      const children = mergeChildren(node.children ?? [], fetched)
      if (!children) return null
      next.push({ ...node, children })
      found = true
      continue
    }
    if (directoryPath.startsWith(`${node.path}/`)) {
      const children = replaceDirectoryChildren(node.children ?? [], directoryPath, fetched)
      if (!children) return null
      next.push({ ...node, children })
      found = true
      continue
    }
    next.push(node)
  }
  return found ? next : null
}

function parentDir(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

export const useTreeStore = create<TreeState>((set, get) => {
  async function doLoad(): Promise<void> {
    const blocking = !get().loaded
    if (blocking) set({ loading: true, error: '' })
    try {
      const data = await api.get<TreeResponse>('/tree')
      set({ nodes: data.nodes, loaded: true, error: '' })
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : '加载文件树失败',
      })
    } finally {
      set({ loading: false })
    }
  }

  async function doRefreshPaths(paths: string[]): Promise<void> {
    if (paths.length === 0) return
    const dirs = new Set(paths.map(parentDir))
    const results = await Promise.all(
      [...dirs].map(async (dir) => {
        try {
          const data = await api.get<{ nodes?: TreeNode[] }>(
            `/tree?path=${encodeURIComponent(dir)}`,
          )
          return { dir, nodes: data.nodes ?? [] }
        } catch {
          return null
        }
      }),
    )
    if (results.some((item) => item === null)) {
      await doLoad()
      return
    }
    let next = get().nodes
    for (const item of results) {
      if (!item) continue
      const merged =
        item.dir === ''
          ? mergeChildren(next, item.nodes)
          : replaceDirectoryChildren(next, item.dir, item.nodes)
      if (!merged) {
        // Structural changes (new directory, missing parent) need a full scan.
        await doLoad()
        return
      }
      next = merged
    }
    set({ nodes: next, loaded: true, error: '' })
  }

  return {
    nodes: [],
    loading: false,
    loaded: false,
    error: '',

    load: () => {
      if (inflight) {
        // Coalesce overlapping refreshes into one trailing reload.
        reloadQueued = true
        return inflight
      }
      inflight = enqueueTreeWork(doLoad).finally(() => {
        inflight = null
        if (reloadQueued) {
          reloadQueued = false
          void get().load()
        }
      })
      return inflight
    },

    refresh: async () => {
      await get().load()
    },

    refreshPaths: (paths: string[]) =>
      enqueueTreeWork(() => doRefreshPaths(paths)),
  }
})
