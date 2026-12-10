import {
  StoreExtensionManager,
  ViewExtensionManager,
} from '@blocksuite/affine-ext-loader'
import { getInternalStoreExtensions } from '@blocksuite/affine/extensions/store'
import { getInternalViewExtensions } from '@blocksuite/affine/extensions/view'
import { MarkdownAdapter } from '@blocksuite/affine-shared/adapters'
import { DocModeExtension, EditorSettingExtension } from '@blocksuite/affine-shared/services'
import { BlockStdScope } from '@blocksuite/std'
import { signal } from '@preact/signals-core'
import { nanoid, type Doc, type Store, type Transformer } from '@blocksuite/store'
import { TestWorkspace } from '@blocksuite/store/test'

import {
  createAssetsManager,
  prepareImageAssets,
  restoreImagePaths,
  type ImageAssets,
} from './assets'
import { joinFrontmatter, splitFrontmatter, type SplitFrontmatter } from './frontmatter'
import { collapseBlankLines } from './markdown-utils'
import { MermaidPreviewProvider } from './code-preview'
import { configureSlashMenu, configureToolbar } from './menu-config'
import { applyPageTitle, pageTitleOf, stripPageTitle } from './title'
import { decodeWikiLinks, encodeWikiLinks } from './wiki-links'

export { parseWikiHref, type WikiLinkParts } from './wiki-links'

export interface DocumentSession {
  workspace: TestWorkspace
  store: Store
  std: BlockStdScope
  host: HTMLElement
  adapter: MarkdownAdapter
  transformer: Transformer
  frontmatter: SplitFrontmatter
  imageAssets: ImageAssets
  dispose: () => void
}

let storeManager: StoreExtensionManager | null = null
let viewManager: ViewExtensionManager | null = null

function managers() {
  if (!storeManager) {
    storeManager = new StoreExtensionManager(getInternalStoreExtensions())
  }
  if (!viewManager) {
    const excluded = new Set([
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
    const providers = [...getInternalViewExtensions(), MermaidPreviewProvider].filter((Provider) => {
      return !excluded.has(new Provider().name)
    })
    viewManager = new ViewExtensionManager(providers)
  }
  return { storeManager, viewManager }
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
): Promise<DocumentSession> {
  const { storeManager: stores, viewManager: views } = managers()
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
  const frontmatter = splitFrontmatter(markdown)
  const body = encodeWikiLinks(frontmatter.body)
  const imageAssets = await prepareImageAssets(body, notePath, workspace.blobSync)

  const snapshot = await adapter.toDocSnapshot({
    file: body,
    assets: imageAssets.manager,
  })
  const docId = (snapshot.meta as { id?: string } | undefined)?.id ?? nanoid()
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

  applyPageTitle(store, displayTitle || frontmatter.title || '')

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
    ],
  })
  configureSlashMenu(std)
  configureToolbar(std)
  const host = std.render() as HTMLElement

  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    host.remove()
    std.unmount()
    store.dispose()
    workspace.dispose()
  }

  return {
    workspace,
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
  result = decodeWikiLinks(result)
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
