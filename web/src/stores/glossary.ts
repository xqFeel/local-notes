import { defineStore } from 'pinia'

import { parseGlossaryMarkdown } from '@/editor/glossary/parse'

export interface GlossaryFileTerm {
  key: string
  term: string
  tags: string[]
}

export interface GlossaryFileView {
  path: string
  name: string
  groups: Array<{ type: string; terms: GlossaryFileTerm[] }>
}

export const useGlossaryStore = defineStore('glossary', {
  state: () => ({
    files: [] as GlossaryFileView[],
  }),
  actions: {
    importMarkdown(path: string, markdown: string) {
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
          })),
        })),
      }

      const existing = this.files.findIndex((file) => file.path === path)
      const updated = existing >= 0
      if (updated) this.files.splice(existing, 1, view)
      else this.files.push(view)
      return { count: terms.length, updated }
    },
    removeFile(path: string) {
      this.files = this.files.filter((file) => file.path !== path)
    },
    clear() {
      this.files = []
    },
  },
})
