import { defineStore } from 'pinia'

import { glossaryConfig } from '@/editor/glossary/config'
import {
  parseGlossaryMarkdown,
  type GlossaryTerm,
} from '@/editor/glossary/parse'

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

export interface GlossaryNode {
  id: string
  type: 'term'
  position: { x: number; y: number }
  data: { key: string; term: string; sourcePath: string }
}

export interface GlossaryEdge {
  id: string
  source: string
  target: string
}

const termIndex = new Map<string, GlossaryTerm>()

export const useGlossaryStore = defineStore('glossary', {
  state: () => ({
    files: [] as GlossaryFileView[],
    nodes: [] as GlossaryNode[],
    edges: [] as GlossaryEdge[],
    lastResult: '',
    sequence: 0,
    version: 0,
  }),
  getters: {
    maxNodes: () => glossaryConfig.maxNodes,
  },
  actions: {
    getTerm(key: string): GlossaryTerm | undefined {
      return termIndex.get(key)
    },
    importMarkdown(path: string, markdown: string) {
      const parsed = parseGlossaryMarkdown(markdown, path)
      const terms = parsed.groups.flatMap((group) => group.terms)
      if (!terms.length) return { count: 0, updated: false }

      for (const [key, term] of termIndex) {
        if (term.sourcePath === path) termIndex.delete(key)
      }

      const keys = new Set<string>()
      const view: GlossaryFileView = {
        path,
        name: parsed.name,
        groups: parsed.groups.map((group) => ({
          type: group.type,
          terms: group.terms.map((term) => {
            termIndex.set(term.key, term)
            keys.add(term.key)
            return { key: term.key, term: term.term, tags: term.tags }
          }),
        })),
      }

      const existing = this.files.findIndex((file) => file.path === path)
      const updated = existing >= 0
      if (updated) this.files.splice(existing, 1, view)
      else this.files.push(view)

      const removed = new Set(
        this.nodes
          .filter(
            (node) =>
              node.data.sourcePath === path && !keys.has(node.data.key),
          )
          .map((node) => node.id),
      )
      if (removed.size) {
        this.nodes = this.nodes.filter((node) => !removed.has(node.id))
        this.edges = this.edges.filter(
          (edge) => !removed.has(edge.source) && !removed.has(edge.target),
        )
      }
      for (const node of this.nodes) {
        if (node.data.sourcePath !== path) continue
        const term = termIndex.get(node.data.key)
        if (term) node.data.term = term.term
      }

      this.version += 1
      return { count: terms.length, updated }
    },
    removeFile(path: string) {
      this.files = this.files.filter((file) => file.path !== path)
      for (const [key, term] of termIndex) {
        if (term.sourcePath === path) termIndex.delete(key)
      }
      const removed = new Set(
        this.nodes
          .filter((node) => node.data.sourcePath === path)
          .map((node) => node.id),
      )
      if (removed.size) {
        this.nodes = this.nodes.filter((node) => !removed.has(node.id))
        this.edges = this.edges.filter(
          (edge) => !removed.has(edge.source) && !removed.has(edge.target),
        )
      }
      this.version += 1
    },
    addNode(
      key: string,
      position: { x: number; y: number },
    ): 'added' | 'limit' | 'missing' {
      const term = termIndex.get(key)
      if (!term) return 'missing'
      if (this.nodes.length >= glossaryConfig.maxNodes) return 'limit'
      this.sequence += 1
      this.nodes.push({
        id: `term-${this.sequence}`,
        type: 'term',
        position,
        data: {
          key: term.key,
          term: term.term,
          sourcePath: term.sourcePath,
        },
      })
      return 'added'
    },
    setResult(text: string) {
      this.lastResult = text
    },
  },
})
