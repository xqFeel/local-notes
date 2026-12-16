import type { MarkdownAST } from '@blocksuite/affine-shared/adapters'
import type { AffineInlineEditor } from '@blocksuite/affine-shared/types'
import type { PhrasingContent } from 'mdast'

export interface DocRef {
  note_id: string
  path: string
  title: string
}

interface WorkspaceLike {
  getDoc: (id: string) => unknown
  createDoc: (id: string) => unknown
  meta: {
    setDocMeta: (id: string, props: { title?: string }) => void
  }
}

interface LinkNode {
  type: 'link'
  url: string
  title?: string | null
  children: Array<{ type?: string; value?: string }>
}

const REFERENCE_NODE = ' '

const byId = new Map<string, DocRef>()
const byPath = new Map<string, DocRef>()
let activePath = ''

export function normalizeDocPath(raw: string): string {
  let value = raw.split('#', 1)[0].replace(/\\/g, '/')
  try {
    value = decodeURIComponent(value)
  } catch {
    // Keep the original value when it is not valid percent-encoding.
  }
  while (value.startsWith('./')) value = value.slice(2)
  while (value.startsWith('/')) value = value.slice(1)
  return value
}

function indexKey(path: string): string {
  return normalizeDocPath(path).toLowerCase()
}

export function setReferenceIndex(entries: DocRef[], currentPath = '') {
  byId.clear()
  byPath.clear()
  activePath = normalizeDocPath(currentPath)
  for (const entry of entries) {
    if (!entry.note_id || !entry.path) continue
    byId.set(entry.note_id, entry)
    byPath.set(indexKey(entry.path), entry)
  }
}

export function addReferenceEntry(entry: DocRef) {
  if (!entry.note_id || !entry.path) return
  byId.set(entry.note_id, entry)
  byPath.set(indexKey(entry.path), entry)
}

export function referenceEntries(): DocRef[] {
  return Array.from(byId.values()).sort((left, right) =>
    left.title.localeCompare(right.title, 'zh-CN'),
  )
}

export function entryById(noteId: string): DocRef | undefined {
  return byId.get(noteId)
}

export function entryByPath(path: string): DocRef | undefined {
  return byPath.get(indexKey(path))
}

function normalizeRelative(path: string): string {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      parts.pop()
      continue
    }
    parts.push(part)
  }
  return parts.join('/')
}

export function relativeDocPath(fromPath: string, toPath: string): string {
  const fromParts = normalizeDocPath(fromPath).split('/').slice(0, -1)
  const targetParts = normalizeDocPath(toPath).split('/')
  let common = 0
  while (
    common < fromParts.length &&
    common < targetParts.length - 1 &&
    fromParts[common] === targetParts[common]
  ) {
    common += 1
  }
  const parts = [
    ...Array.from({ length: fromParts.length - common }, () => '..'),
    ...targetParts.slice(common),
  ]
  const value = parts.join('/')
  return value.startsWith('.') ? value : `./${value}`
}

export function entryForLink(path: string): DocRef | undefined {
  const raw = normalizeDocPath(path)
  const candidates = [raw]
  const slash = activePath.lastIndexOf('/')
  if (slash >= 0) {
    candidates.unshift(`${activePath.slice(0, slash)}/${raw}`)
  }
  for (const candidate of candidates) {
    const entry = byPath.get(indexKey(normalizeRelative(candidate)))
    if (entry) return entry
  }
  return undefined
}

export function ensureStubDoc(workspace: WorkspaceLike, entry: DocRef) {
  if (!workspace.getDoc(entry.note_id)) {
    workspace.createDoc(entry.note_id)
  }
  workspace.meta.setDocMeta(entry.note_id, { title: entry.title })
}

export function insertDocReference(
  inlineEditor: AffineInlineEditor,
  entry: DocRef,
) {
  const inlineRange = inlineEditor.getInlineRange()
  if (!inlineRange) return
  inlineEditor.insertText(inlineRange, REFERENCE_NODE, {
    reference: {
      type: 'LinkedPage',
      pageId: entry.note_id,
      title: entry.title,
    },
  })
  inlineEditor.setInlineRange({
    index: inlineRange.index + 1,
    length: 0,
  })
}

function linkText(link: LinkNode): string {
  return link.children
    .map((child) => (typeof child.value === 'string' ? child.value : ''))
    .join('')
}

function isLocalMarkdownLink(ast: MarkdownAST): ast is MarkdownAST & LinkNode {
  if (ast.type !== 'link' || !('url' in ast) || typeof ast.url !== 'string') {
    return false
  }
  const path = normalizeDocPath(ast.url)
  return path.toLowerCase().endsWith('.md') || path.toLowerCase().endsWith('.markdown')
}

export const localReferenceImportMatcher = {
  name: 'local-doc-reference',
  match: isLocalMarkdownLink,
  toDelta: (ast: MarkdownAST) => {
    const link = ast as LinkNode
    const label = linkText(link)
    const entry = entryForLink(link.url)
    if (!entry) {
      return label
        ? [{ insert: label, attributes: { link: link.url } }]
        : []
    }
    return [
      {
        insert: REFERENCE_NODE,
        attributes: {
          reference: {
            type: 'LinkedPage' as const,
            pageId: entry.note_id,
            title: label || entry.title,
          },
        },
      },
    ]
  },
}

export const localReferenceExportMatcher = {
  name: 'local-doc-reference-export',
  match: (delta: { attributes?: { reference?: unknown } | null }) =>
    !!delta.attributes?.reference,
  toAST: (delta: {
    insert: string
    attributes?: {
      reference?: {
        pageId: string
        title?: string
      } | null
    } | null
  }) => {
    const reference = delta.attributes?.reference
    if (!reference) {
      return { type: 'text', value: delta.insert }
    }

    const entry = entryById(reference.pageId)
    const title = reference.title || entry?.title || delta.insert
    if (!entry) {
      return { type: 'text', value: title }
    }

    const url = relativeDocPath(activePath, entry.path)
    return {
      type: 'link',
      url,
      children: [{ type: 'text', value: title }],
    } as PhrasingContent
  },
}

