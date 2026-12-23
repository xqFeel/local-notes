import {
  StoreExtensionManager,
  ViewExtensionManager,
} from '@blocksuite/affine-ext-loader'
import { getInternalStoreExtensions } from '@blocksuite/affine/extensions/store'
import { getBaseViewExtensions } from './view-extensions'
import { LatexInlinePlaceholderViewExtension } from './latex-inline-placeholder'
import { ReferenceNodeConfigExtension } from '@blocksuite/affine-inline-reference'
import { MarkdownAdapter } from '@blocksuite/affine-shared/adapters'
import { DocModeExtension, EditorSettingExtension } from '@blocksuite/affine-shared/services'
import { LinkedDocViewExtension } from '@blocksuite/affine-widget-linked-doc/view'
import { BlockStdScope } from '@blocksuite/std'
import { signal } from '@preact/signals-core'
import { html } from 'lit'
import { nanoid, type BlockModel, type Doc, type Store, type Transformer } from '@blocksuite/store'
import { TestWorkspace } from '@blocksuite/store/test'

import {
  createAssetsManager,
  prepareImageAssets,
  restoreImagePaths,
  type ImageAssets,
} from './assets'
import { joinFrontmatter, splitFrontmatter, type SplitFrontmatter } from './frontmatter'
import {
  LocalReferenceExportStoreExtension,
  LocalReferenceImportStoreExtension,
} from './doc-reference-extensions'
import {
  ensureStubDoc,
  entryById,
  entryForLink,
  setReferenceIndex,
  type DocRef,
} from './doc-references'
import { documentLinkIcon } from './doc-icons'
import { localDocMenus } from './local-doc-menu'
import { collapseBlankLines } from './markdown-utils'
import { HtmlPreviewProvider, MermaidPreviewProvider, PREVIEW_LANGUAGES } from './code-preview'
import { configureSlashMenu, configureToolbar } from './menu-config'
import { applyPageTitle, pageTitleOf, stripPageTitle } from './title'

export interface DocumentSession {
  workspace: TestWorkspace
  doc: Doc
  store: Store
  std: BlockStdScope
  host: HTMLElement
  adapter: MarkdownAdapter
  transformer: Transformer
  frontmatter: SplitFrontmatter
  imageAssets: ImageAssets
  dispose: () => void
}

/** Bind the reference index to the document being attached (used on cached-session reuse). */
export function setDocumentReferenceIndex(references: DocRef[], notePath = ''): void {
  setReferenceIndex(references, notePath)
}

let storeManager: StoreExtensionManager | null = null
const viewManagers = new Map<string, ViewExtensionManager>()

const EXCLUDED_VIEW_EXTENSIONS = new Set([
  'affine-surface-ref-block',
  'affine-frame-block',
  'affine-brush-gfx',
  'affine-connector-gfx',
  'affine-group-gfx',
  'affine-link-gfx',
  'affine-mindmap-gfx',
  'affine-note-gfx',
  'affine-pointer-gfx',
  'affine-shape-gfx',
  'affine-template-view',
  'affine-text-gfx',
  'affine-edgeless-auto-connect-widget',
  'affine-edgeless-dragging-area-widget',
  'affine-edgeless-selected-rect-widget',
  'affine-edgeless-toolbar-widget',
  'affine-edgeless-zoom-toolbar-widget',
])

type ViewProvider = typeof import('@blocksuite/affine-ext-loader').ViewExtensionProvider

function createViewManager(
  extraBlockProviders: ViewProvider[] = [],
  extraInlineProviders: ViewProvider[] = [],
) {
  const providers = [
    ...getBaseViewExtensions(extraBlockProviders, extraInlineProviders),
    MermaidPreviewProvider,
    HtmlPreviewProvider,
  ].filter((Provider) => !EXCLUDED_VIEW_EXTENSIONS.has(new Provider().name))
  const manager = new ViewExtensionManager(providers)
  manager.configure(LinkedDocViewExtension, {
    triggerKeys: ['@'],
    getMenus: localDocMenus,
  })
  return manager
}

async function managers(includeCodeBlock: boolean, includeInlineLatex: boolean) {
  if (!storeManager) {
    storeManager = new StoreExtensionManager([
      LocalReferenceImportStoreExtension,
      ...getInternalStoreExtensions(),
      LocalReferenceExportStoreExtension,
    ])
  }
  const cacheKey = `${includeCodeBlock ? 'c' : ''}${includeInlineLatex ? 'l' : ''}`
  const existing = viewManagers.get(cacheKey)
  if (existing) return { storeManager, viewManager: existing }

  const extraBlockProviders: ViewProvider[] = []
  const extraInlineProviders: ViewProvider[] = []
  if (includeCodeBlock) {
    // Shiki/Mermaid live behind the code block view extension; only load it
    // for documents that actually contain fenced code blocks.
    const codeBlockModule = await import('@blocksuite/affine-block-code/view')
    extraBlockProviders.push(codeBlockModule.CodeBlockViewExtension)
  }
  if (includeInlineLatex) {
    const inlineLatexModule = await import('@blocksuite/affine-inline-latex/view')
    extraInlineProviders.push(inlineLatexModule.LatexViewExtension)
  } else {
    extraInlineProviders.push(LatexInlinePlaceholderViewExtension)
  }
  const viewManager = createViewManager(extraBlockProviders, extraInlineProviders)
  viewManagers.set(cacheKey, viewManager)
  return { storeManager, viewManager }
}

function hasCodeBlock(markdown: string): boolean {
  return /(^|\n)\s*(?:```|~~~)/.test(markdown)
}

function hasInlineLatex(markdown: string): boolean {
  return /\$[^$\n]+\$/.test(markdown)
}

function localLinkPaths(markdown: string): string[] {
  const paths: string[] = []
  const re = /\]\((?:<([^>]+)>|([^)\s]+))\)/g
  for (const match of markdown.matchAll(re)) {
    const raw = (match[1] ?? match[2] ?? '').split('#', 1)[0]
    if (!/\.md(?:arkdown)?$/i.test(raw)) continue
    let decoded = raw
    try {
      decoded = decodeURIComponent(raw)
    } catch {
      // Keep the raw path when decoding fails.
    }
    paths.push(decoded.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\//, ''))
  }
  return paths
}

function ensureReferencedStubs(workspace: TestWorkspace, markdown: string) {
  for (const path of localLinkPaths(markdown)) {
    const entry = entryForLink(path)
    if (entry) ensureStubDoc(workspace as never, entry)
  }
}

function applyPreviewDefault(store: Store, model: BlockModel) {
  if (model.flavour !== 'affine:code') return
  const props = model.props as {
    language$: { value: string | null }
    preview$: { value: boolean | undefined }
  }
  const language = props.language$.value
  if (PREVIEW_LANGUAGES.has(language ?? '') && props.preview$.value == null) {
    store.updateBlock(model, { preview: true })
  }
}

function applyPreviewDefaults(store: Store) {
  for (const block of store.getBlocksByFlavour('affine:code')) {
    applyPreviewDefault(store, block.model)
  }
}

function ensureInitialParagraph(store: Store) {
  const root = store.root
  if (!root) return
  if (!store.getBlocksByFlavour('affine:note').length) {
    store.addBlock('affine:note', {}, root)
  }
  const note = store.getBlocksByFlavour('affine:note').at(-1)?.model
  if (note && note.children.length === 0) {
    store.addBlock('affine:paragraph', {}, note)
  }
}

async function createWorkspaceDoc(
  workspace: TestWorkspace,
  id: string,
): Promise<Doc | null> {
  // TestMeta must be initialized before addDocMeta accepts new docs.
  workspace.meta.initialize()
  return workspace.createDoc(id)
}

export async function createDocumentSession(
  markdown: string,
  notePath = '',
  displayTitle = '',
  references: DocRef[] = [],
  options: { assetUrl?: (path: string) => string } = {},
): Promise<DocumentSession> {
  const frontmatter = splitFrontmatter(markdown)
  const body = frontmatter.body
  const { storeManager: stores, viewManager: views } = await managers(
    hasCodeBlock(body),
    hasInlineLatex(body),
  )
  setReferenceIndex(references, notePath)
  const workspace = new TestWorkspace({ id: `local-${Date.now()}` })
  ;(workspace as unknown as { storeExtensions: unknown[] }).storeExtensions =
    stores.get('store')

  const seedDoc = await createWorkspaceDoc(workspace, `${workspace.id}-seed`)
  const seedStore = seedDoc?.getStore()
  if (!seedStore) {
    workspace.dispose()
    throw new Error('BlockSuite 无法创建 Store')
  }

  const transformer = seedStore.getTransformer()
  const adapter = new MarkdownAdapter(transformer, seedStore.provider)
  const imageAssets = await prepareImageAssets(body, notePath, workspace.blobSync, options.assetUrl)

  const snapshot = await adapter.toDocSnapshot({
    file: body,
    assets: imageAssets.manager,
  })
  const docId =
    frontmatter.noteId ||
    (snapshot.meta as { id?: string } | undefined)?.id ||
    nanoid()
  const doc = await createWorkspaceDoc(workspace, docId)
  if (!doc) {
    workspace.dispose()
    throw new Error('BlockSuite 无法创建文档')
  }
  doc.load()
  const store = doc.getStore()
  if (!store) {
    workspace.dispose()
    throw new Error('BlockSuite 无法创建 Store')
  }
  await transformer.snapshotToBlock(snapshot.blocks, store)
  if (!store.root) {
    workspace.dispose()
    throw new Error('BlockSuite 无法从 Markdown 创建文档')
  }

  ensureInitialParagraph(store)
  applyPreviewDefaults(store)
  const previewSubscription = store.slots.blockUpdated.subscribe((event) => {
    if (event.type === 'delete') return
    const model = 'model' in event ? event.model : store.getModelById(event.id)
    if (model) applyPreviewDefault(store, model)
  })
  applyPageTitle(store, displayTitle || frontmatter.title || '')
  workspace.meta.setDocMeta(docId, {
    title: displayTitle || frontmatter.title || '',
  })
  ensureReferencedStubs(workspace, body)

  const modeService = {
    getEditorMode: () => 'page' as const,
    getPrimaryMode: () => 'page' as const,
    onPrimaryModeChange: () => ({
      unsubscribe: () => undefined,
      closed: true,
    }),
    setEditorMode: () => undefined,
    setPrimaryMode: () => undefined,
    togglePrimaryMode: () => 'page' as const,
  }
  const editorSetting = { setting$: signal({}) }
  const std = new BlockStdScope({
    store,
    extensions: [
      ...views.get('page'),
      DocModeExtension(modeService as never),
      EditorSettingExtension(editorSetting as never),
      ReferenceNodeConfigExtension({
        customContent: (reference) => {
          const info = reference.referenceInfo
          const title = info.title || entryById(info.pageId)?.title || '未命名文档'
          return html`${documentLinkIcon()}<span class="affine-reference-title"
            >${title}</span
          >`
        },
      }),
    ],
  })
  configureSlashMenu(std)
  configureToolbar(std)
  const host = std.render() as HTMLElement

  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    previewSubscription.unsubscribe()
    host.remove()
    std.unmount()
    store.dispose()
    workspace.dispose()
  }

  return {
    workspace,
    doc,
    store,
    std,
    host,
    adapter,
    transformer,
    frontmatter,
    imageAssets,
    dispose,
  }
}

export async function exportSessionMarkdown(
  session: DocumentSession,
): Promise<string> {
  const snapshot = session.transformer.docToSnapshot(session.store)
  if (!snapshot) {
    throw new Error('BlockSuite 快照导出失败')
  }

  const assets = await createAssetsManager(session.workspace.blobSync)
  const { file } = await session.adapter.fromDocSnapshot({ snapshot, assets })
  const pageTitle = pageTitleOf(snapshot)

  let result = stripPageTitle(file, pageTitle)
  result = restoreImagePaths(result, session.imageAssets.restore)
  // BlockSuite names the default code language "Plain Text"; the source used
  // an empty info string, so restore that instead of inventing a language.
  result = result.replace(
    /^```(?:plain(?:&#x20;| )text|plaintext)\s*$/gim,
    '```',
  )
  // 0.22 parses standalone HTML comments as html code blocks. Restore the
  // original comment form so hand-authored table markers survive a round-trip.
  result = result.replace(/```html\n([\s\S]*?)\n```/g, (match, content: string) => {
    const trimmed = content.trim()
    return trimmed.startsWith('<!--') && trimmed.endsWith('-->') ? trimmed : match
  })
  result = collapseBlankLines(result)
  result = result.replace(/^\n+/, '')
  result = '\n'.repeat(session.frontmatter.leadingNewlines) + result

  return joinFrontmatter(session.frontmatter.raw, result)
}

export async function roundTripMarkdown(
  markdown: string,
  notePath = '',
): Promise<string> {
  const session = await createDocumentSession(markdown, notePath)
  try {
    return await exportSessionMarkdown(session)
  } finally {
    session.dispose()
  }
}
