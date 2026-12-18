import { create } from 'zustand'
import { parseGlossaryMarkdown } from '../lib/parseGlossary'

export interface GlossaryFileTerm {
  key: string
  term: string
  tags: string[]
  sourcePath: string
  type: string
}

export interface GlossaryFileView {
  path: string
  name: string
  groups: Array<{ type: string; terms: GlossaryFileTerm[] }>
}

interface GlossaryState {
  files: GlossaryFileView[]
  importMarkdown: (path: string, markdown: string) => { count: number; updated: boolean }
  removeFile: (path: string) => void
  clear: () => void
}

export const useGlossaryStore = create<GlossaryState>((set) => ({
  files: [],

  importMarkdown: (path, markdown) => {
    const parsed = parseGlossaryMarkdown(markdown, path)
    const terms = parsed.groups.flatMap((group) => group.terms)
    if (!terms.length) return { count: 0, updated: false }

    const view: GlossaryFileView = {
      path,
      name: parsed.name,
      groups: parsed.groups.map((group) => ({
        type: group.type,
        terms: group.terms.map((term) => ({
          key: term.key,
          term: term.term,
          tags: term.tags,
          sourcePath: term.sourcePath,
          type: term.type,
        })),
      })),
    }

    let updated = false
    set((state) => {
      const existing = state.files.findIndex((file) => file.path === path)
      updated = existing >= 0
      if (updated) {
        const next = [...state.files]
        next.splice(existing, 1, view)
        return { files: next }
      }
      return { files: [...state.files, view] }
    })
    return { count: terms.length, updated }
  },

  removeFile: (path) => {
    set((state) => ({ files: state.files.filter((file) => file.path !== path) }))
  },

  clear: () => set({ files: [] }),
}))
