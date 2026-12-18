import { create } from 'zustand'
import {
  createFlowTemplate,
  deleteFlowTemplate,
  listFlowTemplates,
  updateFlowTemplate,
} from '../api/templates'
import type { FlowTemplate, FlowTemplateInput, FlowTemplateUpdate } from '../model/types'

interface TemplateState {
  templates: FlowTemplate[]
  loading: boolean
  loaded: boolean
  error: string
  load: (force?: boolean) => Promise<void>
  create: (input: FlowTemplateInput) => Promise<FlowTemplate>
  update: (id: string, update: FlowTemplateUpdate) => Promise<FlowTemplate>
  remove: (id: string) => Promise<void>
}

export const useTemplateStore = create<TemplateState>((set, get) => ({
  templates: [],
  loading: false,
  loaded: false,
  error: '',

  load: async (force = false) => {
    if (get().loading) return
    if (get().loaded && !force) return
    set({ loading: true, error: '' })
    try {
      const templates = await listFlowTemplates()
      set({ templates, loading: false, loaded: true })
    } catch (error) {
      set({
        loading: false,
        error: error instanceof Error ? error.message : '加载流程模板失败',
      })
    }
  },

  create: async (input) => {
    const template = await createFlowTemplate(input)
    set((state) => ({ templates: [template, ...state.templates], loaded: true }))
    return template
  },

  update: async (id, update) => {
    const template = await updateFlowTemplate(id, update)
    set((state) => ({
      templates: state.templates.map((item) => (item.id === id ? template : item)),
    }))
    return template
  },

  remove: async (id) => {
    await deleteFlowTemplate(id)
    set((state) => ({ templates: state.templates.filter((item) => item.id !== id) }))
  },
}))
