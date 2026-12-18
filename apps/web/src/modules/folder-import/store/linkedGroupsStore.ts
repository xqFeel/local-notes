import { create } from 'zustand'
import { linkedGroupsApi } from '../api'
import type {
  LinkedGroup,
  LinkedGroupStatus,
  LinkedPermission,
  LinkedTreeNode,
} from '../model/types'

export interface LinkedGroupTreeState {
  nodes: LinkedTreeNode[]
  status: LinkedGroupStatus
  loading: boolean
  error: string
}

interface LinkedGroupsState {
  groups: LinkedGroup[]
  trees: Record<string, LinkedGroupTreeState>
  loaded: boolean
  loading: boolean
  error: string
  load: () => Promise<void>
  refreshGroup: (groupId: string) => Promise<boolean>
  createGroup: (path: string, permission: LinkedPermission) => Promise<LinkedGroup>
  updatePermission: (groupId: string, permission: LinkedPermission) => Promise<void>
  removeGroup: (groupId: string) => Promise<void>
}

const EMPTY_TREE: LinkedGroupTreeState = {
  nodes: [],
  status: 'ok',
  loading: false,
  error: '',
}

let loadPromise: Promise<void> | null = null

function statusFromError(error: unknown): string {
  return error instanceof Error ? error.message : '加载引用组失败'
}

export const useLinkedGroupsStore = create<LinkedGroupsState>((set, get) => ({
  groups: [],
  trees: {},
  loaded: false,
  loading: false,
  error: '',

  load: () => {
    if (get().loaded && !get().loading) return Promise.resolve()
    if (loadPromise) return loadPromise
    loadPromise = (async () => {
      set({ loading: true, error: '' })
      try {
        const data = await linkedGroupsApi.list()
        const groups = (data.items ?? []).map((group) => ({
          ...group,
          status: group.status ?? 'ok',
        }))
        set({ groups })
        await Promise.all(groups.map((group) => get().refreshGroup(group.id)))
      } catch (error) {
        set({ error: statusFromError(error) })
      } finally {
        set({ loading: false, loaded: true })
        loadPromise = null
      }
    })()
    return loadPromise
  },

  refreshGroup: async (groupId) => {
    const previous = get().trees[groupId] ?? EMPTY_TREE
    set((state) => ({
      trees: {
        ...state.trees,
        [groupId]: { ...previous, loading: true, error: '' },
      },
    }))
    try {
      const data = await linkedGroupsApi.tree(groupId)
      set((state) => ({
        groups: state.groups.map((group) =>
          group.id === groupId
            ? {
                ...group,
                permission: data.permission ?? group.permission,
                status: data.status,
              }
            : group,
        ),
        trees: {
          ...state.trees,
          [groupId]: {
            nodes: data.nodes ?? [],
            status: data.status ?? 'ok',
            loading: false,
            error: '',
          },
        },
      }))
      return true
    } catch (error) {
      const message = statusFromError(error)
      set((state) => ({
        trees: {
          ...state.trees,
          [groupId]: {
            ...previous,
            loading: false,
            error: message,
          },
        },
      }))
      return false
    }
  },

  createGroup: async (path, permission) => {
    const group = await linkedGroupsApi.create(path, permission)
    const existing = get().groups.some((item) => item.id === group.id)
    set((state) => ({
      groups: existing
        ? state.groups
        : [...state.groups, { ...group, status: group.status ?? 'ok' }],
    }))
    await get().refreshGroup(group.id)
    return group
  },

  updatePermission: async (groupId, permission) => {
    const updated = await linkedGroupsApi.updatePermission(groupId, permission)
    set((state) => ({
      groups: state.groups.map((group) =>
        group.id === groupId
          ? { ...group, ...updated, status: group.status ?? updated.status ?? 'ok' }
          : group,
      ),
    }))
  },

  removeGroup: async (groupId) => {
    await linkedGroupsApi.remove(groupId)
    set((state) => {
      const trees = { ...state.trees }
      delete trees[groupId]
      return {
        groups: state.groups.filter((group) => group.id !== groupId),
        trees,
      }
    })
  },
}))
