import type { LinkedMenuGroup } from '@blocksuite/affine-widget-linked-doc'
import type { AffineInlineEditor } from '@blocksuite/affine-shared/types'
import type { EditorHost } from '@blocksuite/std'

import { api } from '@custom-notes/shared'

import { documentLinkIcon } from './doc-icons'

import {
  addReferenceEntry,
  ensureStubDoc,
  insertDocReference,
  referenceEntries,
  type DocRef,
} from './doc-references'

interface SearchItem {
  title: string
  path: string
  note_id?: string | null
}

interface SearchResponse {
  items: SearchItem[]
}

interface WorkspaceLike {
  getDoc: (id: string) => unknown
  createDoc: (id: string) => unknown
  meta: {
    setDocMeta: (id: string, props: { title?: string }) => void
  }
}

export async function localDocMenus(
  query: string,
  abort: () => void,
  editorHost: EditorHost,
  inlineEditor: AffineInlineEditor,
  signal: AbortSignal,
): Promise<LinkedMenuGroup[]> {
  const currentId = editorHost.store.id
  let entries: DocRef[]

  if (query.trim()) {
    const data = await api.get<SearchResponse>(
      `/search?q=${encodeURIComponent(query.trim())}&limit=8`,
    )
    if (signal.aborted) return []
    entries = data.items
      .filter((item) => item.note_id)
      .map((item) => ({
        note_id: item.note_id as string,
        path: item.path,
        title: item.title,
      }))
  } else {
    entries = referenceEntries()
  }

  entries = entries.filter((entry) => entry.note_id !== currentId)

  return [
    {
      name: '本地文档',
      items: entries.map((entry) => ({
        key: entry.note_id,
        name: entry.title,
        suffix: entry.path,
        icon: documentLinkIcon(),
        action: () => {
          abort()
          ensureStubDoc(editorHost.store.workspace as unknown as WorkspaceLike, entry)
          addReferenceEntry(entry)
          insertDocReference(inlineEditor, entry)
        },
      })),
      maxDisplay: 8,
    },
  ]
}
