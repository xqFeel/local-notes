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
import { InlineEditor } from '@blocksuite/std/inline'
import { GfxController } from '@blocksuite/std/gfx'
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
import {
  applyImageAlignments,
  applyTableWidths,
  collectImageAlignments,
  collectTableWidths,
  expandBlankParagraphs,
  expandEmptyTaskListItems,
  extractImageAlignments,
  extractTableWidths,
  insertImageAlignments,
  insertTableWidths,
  markEmptyParagraphs,
  restoreBlankParagraphs,
  stripBlankParagraphSentinels,
  stripEmptyTodoSentinels,
  type SnapshotBlockLike,
} from './markdown-utils'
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
const viewManagerPromises = new Map<string, Promise<ViewExtensionManager>>()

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

const READONLY_EXCLUDED_VIEW_EXTENSIONS = new Set([
  'affine-drag-handle-widget',
  'affine-keyboard-toolbar-widget',
  'affine-slash-menu-widget',
  'affine-toolbar-widget',
  'affine-linked-doc-widget',
  'affine-page-dragging-area-widget',
  'affine-remote-selection-widget',
  'affine-frame-panel-fragment',
  'affine-outline-fragment',
  'affine-adapter-panel-fragment',
  'local-add-block-widget',
])

type ViewProvider = typeof import('@blocksuite/affine-ext-loader').ViewExtensionProvider

function createViewManager(
  extraBlockProviders: ViewProvider[] = [],
  extraInlineProviders: ViewProvider[] = [],
  readOnly = false,
) {
  const providers = [
    ...getBaseViewExtensions(extraBlockProviders, extraInlineProviders),
    MermaidPreviewProvider,
    HtmlPreviewProvider,
  ].filter((Provider) => {
    const name = new Provider().name
    if (EXCLUDED_VIEW_EXTENSIONS.has(name)) return false
    return !(readOnly && READONLY_EXCLUDED_VIEW_EXTENSIONS.has(name))
  })
  const manager = new ViewExtensionManager(providers)
  manager.configure(LinkedDocViewExtension, {
    triggerKeys: ['@'],
    getMenus: localDocMenus,
  })
  return manager
}

interface CodeBlockHighlighterLike {
  highlighter$: unknown
  readonly themeKey?: string
  __localNotesHighlighterOwner?: boolean
}

interface SharedHighlighterState {
  signal: unknown
  getThemeKey: () => string | undefined
}

let sharedHighlighterState: SharedHighlighterState | null = null

/**
 * Reuse one Shiki highlighter across document sessions. Creating a fresh
 * Oniguruma highlighter per session recompiles language grammars on every
 * cold document open, which dominates first-render latency for docs with code.
 */
function shareCodeBlockHighlighter(extensions: unknown[]) {
  const extension = extensions.find(
    (item) =>
      typeof item === 'function' &&
      (item as { key?: string }).key === 'code-block-highlighter',
  ) as { prototype: Record<string, unknown> } | undefined
  const proto = extension?.prototype as
    | {
        __localNotesSharedHighlighter?: boolean
        mounted?: (this: CodeBlockHighlighterLike) => void
        unmounted?: (this: CodeBlockHighlighterLike) => void
      }
    | undefined
  if (!proto || proto.__localNotesSharedHighlighter || !proto.mounted) return
  proto.__localNotesSharedHighlighter = true
  const originalMounted = proto.mounted
  proto.mounted = function (this: CodeBlockHighlighterLike) {
    if (!sharedHighlighterState) {
      this.__localNotesHighlighterOwner = true
      sharedHighlighterState = {
        signal: this.highlighter$,
        getThemeKey: () => this.themeKey,
      }
      originalMounted.call(this)
      return
    }
    if (this.__localNotesHighlighterOwner) return
    this.highlighter$ = sharedHighlighterState.signal
    Object.defineProperty(this, 'themeKey', {
      configurable: true,
      get: () => sharedHighlighterState?.getThemeKey(),
    })
  }
  proto.unmounted = function () {
    // The shared highlighter intentionally outlives individual sessions.
  }
}

interface InlineEditorSyncLike {
  rootElement?: Element | null
  syncInlineRange: (inlineRange?: unknown) => void
  mount: (...args: unknown[]) => unknown
}

let inlineRangeSyncPatched = false

/**
 * Pre-rendered sessions are hidden with aria-hidden until layout is ready.
 * Skip inline-range DOM sync while hidden: it queries the whole document and
 * forces an early layout pass before all blocks have finished mounting.
 */
function deferHiddenInlineRangeSync() {
  if (inlineRangeSyncPatched) return
  inlineRangeSyncPatched = true
  const proto = InlineEditor.prototype as unknown as InlineEditorSyncLike
  const originalMount = proto.mount
  proto.mount = function (this: InlineEditorSyncLike, ...args: unknown[]) {
    const originalSync = this.syncInlineRange
    this.syncInlineRange = (inlineRange?: unknown) => {
      const root = this.rootElement
      if (root?.closest('.affine-page-viewport[aria-hidden="true"]')) return
      return originalSync.call(this, inlineRange)
    }
    return originalMount.apply(this, args)
  }
}

interface ImportTreeNode {
  draft: { id: string; flavour: string; props: Record<string, unknown> }
  snapshot: unknown
  children: ImportTreeNode[]
}

interface TransformerInternals {
  _snapshotToBlock?: (snapshot: unknown, doc: Store) => Promise<unknown>
  _insertBlockTree?: (
    nodes: ImportTreeNode[],
    doc: Store,
    parentId?: string,
    startIndex?: number,
    counter?: number,
  ) => number
  _slots?: { afterImport: { next: (payload: unknown) => void } }
}

const optimizedTransformers = new WeakSet<object>()

/**
 * BlockSuite's default snapshot import yields with scheduler.yield() every 100
 * blocks and validates the entire snapshot with zod first. Both add noticeable
 * latency for 300+ block documents; the snapshot comes from our own adapter.
 */
function optimizeTransformerImport(transformer: Transformer) {
  const internals = transformer as unknown as TransformerInternals
  if (optimizedTransformers.has(transformer)) return
  if (!internals._snapshotToBlock || !internals._insertBlockTree || !internals._slots) {
    return
  }
  optimizedTransformers.add(transformer)
  const slots = internals._slots
  const insertTree = (
    nodes: ImportTreeNode[],
    doc: Store,
    parentId?: string,
    startIndex?: number,
    counter = 0,
  ): number => {
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index]
      const { id, flavour, props } = node.draft
      const actualIndex = startIndex !== undefined ? startIndex + index : undefined
      doc.addBlock(flavour as never, { id, ...props } as never, parentId, actualIndex)
      const model = doc.getBlock(id)?.model
      if (!model) throw new Error(`Block not found by id ${id}`)
      slots.afterImport.next({ type: 'block', model, snapshot: node.snapshot })
      counter += 1
      if (node.children.length > 0) {
        counter = insertTree(node.children, doc, id, undefined, counter)
      }
    }
    return counter
  }
  internals._insertBlockTree = insertTree
}

let readonlyGfxMountPatched = false
function skipReadonlyGfxMount() {
  if (readonlyGfxMountPatched) return
  readonlyGfxMountPatched = true
  const proto = GfxController.prototype as unknown as {
    mounted?: (this: { std?: { store?: { readonly?: boolean } } }) => void
    __localNotesReadonlyGfx?: boolean
  }
  if (!proto.mounted) return
  proto.__localNotesReadonlyGfx = true
  const originalMounted = proto.mounted
  proto.mounted = function (this: { std?: { store?: { readonly?: boolean } } }) {
    if (this.std?.store?.readonly) return
    return originalMounted.call(this)
  }
}

/** Load block/inline feature modules ahead of the first document that needs them. */

export async function preloadDocumentExtensions(): Promise<void> {
  await Promise.all([
    import('@blocksuite/affine-block-code/view'),
    import('@blocksuite/affine-inline-latex/view'),
  ])
  // Prepare read-only view managers up front so the first cold linked-group
  // document does not pay the extension registration cost on click.
  await Promise.all([
    managers(false, false, true),
    managers(true, false, true),
    managers(false, true, true),
    managers(true, true, true),
  ])
}

async function managers(
  includeCodeBlock: boolean,
  includeInlineLatex: boolean,
  readOnly = false,
) {
  if (!storeManager) {
    storeManager = new StoreExtensionManager([
      LocalReferenceImportStoreExtension,
      ...getInternalStoreExtensions(),
      LocalReferenceExportStoreExtension,
    ])
  }
  const cacheKey = `${includeCodeBlock ? 'c' : ''}${includeInlineLatex ? 'l' : ''}${readOnly ? 'r' : ''}`
  const existing = viewManagers.get(cacheKey)
  if (existing) return { storeManager, viewManager: existing }
  const inflight = viewManagerPromises.get(cacheKey)
  if (inflight) return { storeManager, viewManager: await inflight }

  const build = (async () => {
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
    const viewManager = createViewManager(extraBlockProviders, extraInlineProviders, readOnly)
    viewManagers.set(cacheKey, viewManager)
    return viewManager
  })()
  viewManagerPromises.set(cacheKey, build)
  try {
    return { storeManager, viewManager: await build }
  } finally {
    viewManagerPromises.delete(cacheKey)
  }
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
  options: { assetUrl?: (path: string) => string; readOnly?: boolean } = {},
): Promise<DocumentSession> {
  const frontmatter = splitFrontmatter(markdown)
  const body = frontmatter.body
  const readOnly = options.readOnly === true
  const { storeManager: stores, viewManager: views } = await managers(
    hasCodeBlock(body),
    hasInlineLatex(body),
    readOnly,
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
  optimizeTransformerImport(transformer)
  const adapter = new MarkdownAdapter(transformer, seedStore.provider)
  const imageAssets = await prepareImageAssets(body, notePath, workspace.blobSync, options.assetUrl)

  const { markdown: bodyWithoutImageAlign, alignments: imageAlignments } =
    extractImageAlignments(body)
  const { markdown: bodyWithoutTableWidths, widths: tableWidths } =
    extractTableWidths(bodyWithoutImageAlign)
  const snapshot = await adapter.toDocSnapshot({
    file: expandBlankParagraphs(expandEmptyTaskListItems(bodyWithoutTableWidths)),
    assets: imageAssets.manager,
  })
  stripBlankParagraphSentinels(snapshot.blocks as unknown as SnapshotBlockLike)
  stripEmptyTodoSentinels(snapshot.blocks as unknown as SnapshotBlockLike)
  applyImageAlignments(snapshot.blocks as unknown as SnapshotBlockLike, imageAlignments)
  applyTableWidths(snapshot.blocks as unknown as SnapshotBlockLike, tableWidths)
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
  const transformerInternals = transformer as unknown as TransformerInternals
  if (transformerInternals._snapshotToBlock) {
    await transformerInternals._snapshotToBlock(snapshot.blocks, store)
  } else {
    await transformer.snapshotToBlock(snapshot.blocks, store)
  }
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
  const pageExtensions = views.get('page')
  shareCodeBlockHighlighter(pageExtensions)
  deferHiddenInlineRangeSync()
  skipReadonlyGfxMount()
  const std = new BlockStdScope({
    store,
    extensions: [
      ...pageExtensions,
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
  if (!readOnly) {
    configureSlashMenu(std)
    configureToolbar(std)
  }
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
  const imageAlignments = collectImageAlignments(
    snapshot.blocks as unknown as SnapshotBlockLike,
  )
  const tableWidths = collectTableWidths(snapshot.blocks as unknown as SnapshotBlockLike)
  markEmptyParagraphs(snapshot.blocks as unknown as SnapshotBlockLike)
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
  result = restoreBlankParagraphs(result)
  result = insertTableWidths(result, tableWidths)
  result = insertImageAlignments(result, imageAlignments)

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
