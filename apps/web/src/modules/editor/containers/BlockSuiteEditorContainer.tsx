import '@local-notes/editor/theme.css'
import '@toeverything/theme/style.css'
import '@toeverything/theme/fonts.css'
import 'katex/dist/katex.min.css'

import { RefNodeSlotsProvider } from '@blocksuite/affine-inline-reference'
import { TextSelection } from '@blocksuite/std'
import { api, relativeAssetPath } from '@local-notes/shared'
import { DocumentSkeleton } from '@local-notes/ui'
import {
  appendEmptyParagraph,
  copyDocumentSelection,
  deleteDocumentSelection,
  hasBlockSelection,
  normalizeImageAlignment,
  setDocumentReferenceIndex,
  undoDocumentSession,
  type DocumentSession,
} from '@local-notes/editor'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { DocumentCardPopoverContainer } from '@/modules/doc-preview'
import type { EditorHandle, OutlinePosition } from './types'
import '../editor.css'

type DocumentModule = typeof import('@local-notes/editor')

interface Runtime {
  documentModule: DocumentModule
}

function perfMark(name: string) {
  if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
    performance.mark(name)
  }
}

function perfMeasure(name: string, start: string, end: string) {
  if (typeof performance === 'undefined' || typeof performance.measure !== 'function') return
  try {
    performance.measure(name, start, end)
  } catch {
    /* ignore missing marks */
  }
}

const RUNTIME_KEY = '__localNotesBlockSuiteRuntime'
type RuntimeWindow = Window & { [RUNTIME_KEY]?: Promise<Runtime> }

interface ReferenceItem {
  note_id: string
  path: string
  title: string
}

const REFERENCES_CACHE_TTL_MS = 60_000
const REFERENCES_STALE_TTL_MS = 5 * 60_000
let referencesCache: { items: ReferenceItem[]; loadedAt: number } | null = null
let referencesInflight: Promise<ReferenceItem[]> | null = null

function loadReferences(): Promise<ReferenceItem[]> {
  const now = Date.now()
  if (referencesCache && now - referencesCache.loadedAt < REFERENCES_CACHE_TTL_MS) {
    return Promise.resolve(referencesCache.items)
  }
  if (referencesInflight) return referencesInflight
  const stale =
    referencesCache && now - referencesCache.loadedAt < REFERENCES_STALE_TTL_MS
      ? referencesCache.items
      : null
  const request: Promise<ReferenceItem[]> = api
    .get<{ items: ReferenceItem[] }>('/docs/refs')
    .then((data) => {
      referencesCache = { items: data.items, loadedAt: Date.now() }
      return data.items
    })
    .catch(() => stale ?? [])
    .finally(() => {
      if (referencesInflight === request) referencesInflight = null
    })
  referencesInflight = request
  if (stale) {
    void request
    return Promise.resolve(stale)
  }
  return request
}

interface CachedSessionEntry {
  key: string
  session: DocumentSession
  /** Hidden DOM wrapper kept connected so switching back does not reconnect all custom elements. */
  viewport?: HTMLElement
  markdown: string
  path: string
  title: string
  readOnly: boolean
  linkedGroupId?: string
  at: number
}

interface SessionMeta {
  key: string
  markdown: string
  path: string
  title: string
  readOnly: boolean
  linkedGroupId?: string
}

const SESSION_CACHE_LIMIT = 12
const SESSION_CACHE_MAX_TOTAL_CHARS = 300_000
const SESSION_CACHE_TTL_MS = 5 * 60_000
const sessionCache = new Map<string, CachedSessionEntry>()

function disposeCachedEntry(entry: CachedSessionEntry): void {
  try {
    entry.session.dispose()
  } finally {
    entry.viewport?.remove()
  }
}

function sweepSessionCache(now = Date.now()): void {
  for (const [key, entry] of sessionCache) {
    if (now - entry.at > SESSION_CACHE_TTL_MS) {
      sessionCache.delete(key)
      disposeCachedEntry(entry)
    }
  }
}

/**
 * Cached sessions keep their BlockSuite editor hosts connected inside this
 * component's DOM stack. If the container unmounts, those hosts are detached;
 * reattaching them later would remount the same std and duplicate BlockSuite's
 * clipboard/lifecycle watchers. Dispose them together with the container.
 */
function clearSessionCache(): void {
  for (const [key, entry] of sessionCache) {
    sessionCache.delete(key)
    disposeCachedEntry(entry)
  }
}

function markdownFingerprint(markdown: string): string {
  let hash = 2166136261
  for (let index = 0; index < markdown.length; index += 1) {
    hash ^= markdown.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `${(hash >>> 0).toString(16)}:${markdown.length}`
}

function sessionCacheKey(input: {
  markdown: string
  path: string
  title: string
  readOnly: boolean
  linkedGroupId?: string
}): string {
  return [
    input.linkedGroupId ?? '__vault__',
    input.path,
    input.readOnly ? 'ro' : 'rw',
    input.title,
    markdownFingerprint(input.markdown),
  ].join('\u0000')
}

function takeCachedSession(key: string): CachedSessionEntry | null {
  sweepSessionCache()
  const entry = sessionCache.get(key)
  if (!entry) return null
  sessionCache.delete(key)
  return entry
}

function putCachedSession(entry: CachedSessionEntry): void {
  sweepSessionCache()
  entry.at = Date.now()
  for (const [key, existing] of sessionCache) {
    if (
      key === entry.key ||
      (existing.path === entry.path && existing.linkedGroupId === entry.linkedGroupId)
    ) {
      sessionCache.delete(key)
      disposeCachedEntry(existing)
    }
  }
  sessionCache.set(entry.key, entry)
  let totalChars = 0
  for (const cached of sessionCache.values()) totalChars += cached.markdown.length
  while (
    sessionCache.size > SESSION_CACHE_LIMIT ||
    (totalChars > SESSION_CACHE_MAX_TOTAL_CHARS && sessionCache.size > 1)
  ) {
    const oldestKey = sessionCache.keys().next().value
    if (oldestKey === undefined) break
    const oldest = sessionCache.get(oldestKey)
    sessionCache.delete(oldestKey)
    totalChars -= oldest?.markdown.length ?? 0
    if (oldest) disposeCachedEntry(oldest)
  }
}

function waitForNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    let timer = 0
    const finish = () => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      resolve()
    }
    timer = window.setTimeout(finish, 80)
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(finish)
    } else {
      finish()
    }
  })
}

async function waitForSessionLayout(
  host: HTMLElement,
  viewport: HTMLDivElement,
  isCurrent: () => boolean,
): Promise<boolean> {
  const litHost = host as HTMLElement & { updateComplete?: Promise<unknown> }
  try {
    await litHost.updateComplete
  } catch {
    /* render errors are surfaced by the caller's session */
  }
  if (!isCurrent()) return false
  await waitForNextPaint()
  if (!isCurrent()) return false
  let height = Math.ceil(viewport.getBoundingClientRect().height)
  if (height <= 0) {
    await waitForNextPaint()
    if (!isCurrent()) return false
    height = Math.ceil(viewport.getBoundingClientRect().height)
  }
  if (height > 0) viewport.dataset.contentHeight = String(height)
  return isCurrent()
}

function resetDisposedHighlighters(session: DocumentSession) {
  const watchers = (
    session.std as unknown as {
      _lifeCycleWatchers?: Iterable<[unknown, { highlighter$?: { value: unknown } }]>
    }
  )._lifeCycleWatchers
  if (!watchers) return
  try {
    for (const [, watcher] of watchers) {
      if (watcher?.highlighter$) watcher.highlighter$.value = null
    }
  } catch {
    /* code block extension is not enabled for this document */
  }
}

function loadRuntime(): Promise<Runtime> {
  const target = window as RuntimeWindow
  if (!target[RUNTIME_KEY]) {
    target[RUNTIME_KEY] = (async () => {
      const documentModule = await import('@local-notes/editor')
      // Start fetching optional code/latex feature modules while the first
      // document builds, so later cold opens do not pay dynamic import cost.
      void documentModule.preloadDocumentExtensions().catch(() => undefined)
      return { documentModule }
    })().catch((error: unknown) => {
      delete target[RUNTIME_KEY]
      throw error
    })
  }
  return target[RUNTIME_KEY]
}

function isEmptyMarkdown(markdown: string): boolean {
  const body = markdown
    .replace(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/, '')
    .trim()
  return !body
}

function resolveTitle(title: string, path: string): string {
  const explicit = title.trim()
  if (explicit) return explicit
  const name = path.split('/').pop() ?? ''
  return name.replace(/\.(md|markdown)$/i, '').trim() || '未命名'
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

function filesFrom(event: ClipboardEvent | DragEvent): File[] {
  const transfer = event instanceof ClipboardEvent ? event.clipboardData : event.dataTransfer
  if (!transfer) return []
  const files = Array.from(transfer.files).filter((file) => file.type.startsWith('image/'))
  if (files.length) return files
  return Array.from(transfer.items ?? [])
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file))
}

function syncImageAlignmentAttributes(root: HTMLElement, store: DocumentSession['store']) {
  root.querySelectorAll<HTMLElement>('affine-image[data-block-id]').forEach((element) => {
    const blockId = element.getAttribute('data-block-id')
    const model = blockId ? store.getModelById(blockId) : null
    if (!model || model.flavour !== 'affine:image') return
    const align = normalizeImageAlignment((model.props as { align?: unknown }).align)
    if (element.dataset.imageAlign !== align) element.dataset.imageAlign = align
  })
}

interface BlockText {
  toString: () => string
}

interface BlockItem {
  id: string
  el: HTMLElement
  text: string
  level: number
}

export interface BlockSuiteEditorContainerProps {
  markdown: string
  path?: string
  title?: string
  readOnly?: boolean
  linkedGroupId?: string
  allowAssetUpload?: boolean
  autofocus?: boolean
  switching?: boolean
  exportDelay?: number
  onUpdateMarkdown?: (markdown: string) => void
  onEdit?: () => void
  onChange?: () => void
  onReady?: () => void
  onError?: (message: string) => void
  onFlushMarkdown?: (markdown: string) => void
  onFlushStart?: (promise: Promise<string>) => void
}

/** Container that mounts the imperative BlockSuite document session inside React. */
export const BlockSuiteEditorContainer = forwardRef<EditorHandle, BlockSuiteEditorContainerProps>(
  function BlockSuiteEditorContainer(
    {
      markdown,
      path = '',
      title = '',
      readOnly = false,
      linkedGroupId,
      allowAssetUpload = true,
      autofocus = false,
      switching = false,
      exportDelay = 800,
      onUpdateMarkdown,
      onEdit,
      onChange,
      onReady,
      onError,
      onFlushMarkdown,
      onFlushStart,
    },
    ref,
  ) {
    const propsRef = useRef({
      markdown,
      path,
      title,
      readOnly,
      linkedGroupId,
      allowAssetUpload,
      autofocus,
      exportDelay,
      onUpdateMarkdown,
      onEdit,
      onChange,
      onReady,
      onError,
      onFlushMarkdown,
      onFlushStart,
    })
    propsRef.current = {
      markdown,
      path,
      title,
      readOnly,
      linkedGroupId,
      allowAssetUpload,
      autofocus,
      exportDelay,
      onUpdateMarkdown,
      onEdit,
      onChange,
      onReady,
      onError,
      onFlushMarkdown,
      onFlushStart,
    }

    const hostRef = useRef<HTMLDivElement>(null)
    const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
    const [errorMessage, setErrorMessage] = useState('')
    const [cardOpen, setCardOpen] = useState(false)
    const [cardX, setCardX] = useState(0)
    const [cardY, setCardY] = useState(0)
    const [cardRefId, setCardRefId] = useState('')
    const [emptyGuideHidden, setEmptyGuideHidden] = useState(false)
    const [guideLeft, setGuideLeft] = useState(80)
    const [guideTop, setGuideTop] = useState(80)

    const mountedRef = useRef(false)
    const rootRef = useRef<HTMLDivElement | null>(null)
    const buildTokenRef = useRef(0)
    const sessionRef = useRef<DocumentSession | null>(null)
    const activeMetaRef = useRef<SessionMeta | null>(null)
    const editorElRef = useRef<HTMLElement | null>(null)
    const activeViewportRef = useRef<HTMLDivElement | null>(null)
    const viewportStackRef = useRef<HTMLDivElement | null>(null)
    const viewportResizeObserverRef = useRef<ResizeObserver | null>(null)
    const disposablesRef = useRef<Array<{ dispose: () => void }>>([])
    const draggingBlockRef = useRef(false)
    const dragGuideRef = useRef<HTMLDivElement | null>(null)
    const scrollTimersRef = useRef<number[]>([])
    const scrollCleanupRef = useRef<(() => void) | null>(null)
    const scrollRafRef = useRef<number | null>(null)
    const programmaticScrollRef = useRef(false)
    const userEditedRef = useRef(false)
    const exportTimerRef = useRef<number | undefined>(undefined)
    const lastExportedRef = useRef('')
    const lastPathRef = useRef('')
    const lastTitleRef = useRef('')
    const docVersionRef = useRef(0)
    const exportedVersionRef = useRef(-1)
    const exportedMarkdownRef = useRef<string | null>(null)
    const exportInFlightRef = useRef<{ version: number; promise: Promise<string> } | null>(
      null,
    )

    const resolvedTitle = resolveTitle(title, path)
    const isEmptyDoc = isEmptyMarkdown(markdown)
    const isEmptyDocRef = useRef(isEmptyDoc)
    isEmptyDocRef.current = isEmptyDoc
    const resolvedTitleRef = useRef(resolvedTitle)
    resolvedTitleRef.current = resolvedTitle

    function clearExportTimer() {
      window.clearTimeout(exportTimerRef.current)
      exportTimerRef.current = undefined
    }

    function hideDragGuide() {
      dragGuideRef.current?.remove()
      dragGuideRef.current = null
    }

    function cancelSmoothScroll() {
      for (const timer of scrollTimersRef.current) window.clearTimeout(timer)
      scrollTimersRef.current = []
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current)
        scrollRafRef.current = null
      }
      programmaticScrollRef.current = false
      scrollCleanupRef.current?.()
      scrollCleanupRef.current = null
    }

    function detachSession(cacheForReuse: boolean) {
      cancelSmoothScroll()
      clearExportTimer()
      const cleanForCache =
        docVersionRef.current === exportedVersionRef.current &&
        exportInFlightRef.current === null
      exportInFlightRef.current = null
      exportedVersionRef.current = -1
      exportedMarkdownRef.current = null
      docVersionRef.current = 0
      for (const disposable of disposablesRef.current) disposable.dispose()
      disposablesRef.current = []
      hideDragGuide()
      const active = sessionRef.current
      const meta = activeMetaRef.current
      const viewport = activeViewportRef.current
      editorElRef.current = null
      activeViewportRef.current = null
      sessionRef.current = null
      activeMetaRef.current = null
      if (!active) return
      if (hostRef.current) hostRef.current.scrollTop = 0
      if (cacheForReuse && meta && cleanForCache) {
        if (viewport) {
          viewport.style.opacity = '0'
          viewport.style.zIndex = '0'
          viewport.setAttribute('aria-hidden', 'true')
        }
        putCachedSession({
          key: sessionCacheKey({
            markdown: meta.markdown,
            path: meta.path,
            title: meta.title,
            readOnly: meta.readOnly,
            linkedGroupId: meta.linkedGroupId,
          }),
          session: active,
          viewport: viewport ?? undefined,
          markdown: meta.markdown,
          path: meta.path,
          title: meta.title,
          readOnly: meta.readOnly,
          linkedGroupId: meta.linkedGroupId,
          at: Date.now(),
        })
      } else {
        if (viewport) viewport.remove()
        else active.host.remove()
        active.dispose()
      }
    }

    function destroySession() {
      detachSession(false)
    }

    function openReferenceCard(pageId: string, event?: MouseEvent) {
      setCardRefId(pageId)
      setCardX(event?.clientX ?? window.innerWidth / 2)
      setCardY(event?.clientY ?? 160)
      setCardOpen(true)
    }

    async function exportCurrent(): Promise<string> {
      const active = sessionRef.current
      if (!active) return propsRef.current.markdown
      while (true) {
        if (sessionRef.current !== active) return propsRef.current.markdown
        const version = docVersionRef.current
        // Reuse the latest preview export when the document has not changed
        // since it ran (autosave usually fires shortly after the 800ms preview).
        if (
          exportedVersionRef.current === version &&
          exportedMarkdownRef.current !== null
        ) {
          return exportedMarkdownRef.current
        }
        const inflight = exportInFlightRef.current
        if (inflight) {
          if (inflight.version === version) return inflight.promise
          try {
            await inflight.promise
          } catch {
            // Retry with the latest document version.
          }
          continue
        }
        const promise = (async () => {
          const runtime = await loadRuntime()
          if (sessionRef.current !== active) return propsRef.current.markdown
          const next = await runtime.documentModule.exportSessionMarkdown(active)
          if (sessionRef.current === active) {
            exportedVersionRef.current = version
            exportedMarkdownRef.current = next
            lastExportedRef.current = next
            if (activeMetaRef.current) activeMetaRef.current.markdown = next
          }
          return next
        })()
        const entry = { version, promise }
        exportInFlightRef.current = entry
        try {
          return await promise
        } finally {
          if (exportInFlightRef.current === entry) exportInFlightRef.current = null
        }
      }
    }

    async function emitExport() {
      const active = sessionRef.current
      if (!active) return
      try {
        const nextMarkdown = await exportCurrent()
        if (sessionRef.current !== active) return
        lastExportedRef.current = nextMarkdown
        propsRef.current.onUpdateMarkdown?.(nextMarkdown)
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Markdown 导出失败'
        setErrorMessage(message)
        propsRef.current.onError?.(message)
      }
    }

    function scheduleExport() {
      if (!sessionRef.current || !userEditedRef.current) return
      clearExportTimer()
      exportTimerRef.current = window.setTimeout(
        () => void emitExport(),
        propsRef.current.exportDelay,
      )
    }

    function showDragGuide(left: number, top: number, width: number) {
      if (!dragGuideRef.current) {
        const guide = document.createElement('div')
        guide.className = 'bs-drag-guide'
        document.body.append(guide)
        dragGuideRef.current = guide
      }
      dragGuideRef.current.style.left = `${Math.max(0, left)}px`
      dragGuideRef.current.style.top = `${Math.max(0, top)}px`
      dragGuideRef.current.style.width = `${Math.max(0, width)}px`
    }

    function currentBlockId(): string | null {
      const selected = sessionRef.current?.std.selection.find(TextSelection)
      if (selected?.blockId) return selected.blockId

      const active = document.activeElement
      if (!(active instanceof Element)) return null
      return active.closest('[data-block-id]')?.getAttribute('data-block-id') ?? null
    }

    function insertImageBlock(blobId: string) {
      const active = sessionRef.current
      if (!active || propsRef.current.readOnly) return
      const store = active.store
      const note = store.getBlocksByFlavour('affine:note')[0]?.model
      if (!note) return

      const id = currentBlockId()
      const current = id ? store.getModelById(id) : null
      let anchorBlock = current
      while (anchorBlock?.parent && anchorBlock.parent.flavour !== 'affine:note') {
        anchorBlock = anchorBlock.parent
      }

      const parent = anchorBlock?.parent ?? note
      const index = anchorBlock
        ? parent.children.findIndex((child) => child.id === anchorBlock?.id) + 1
        : undefined

      userEditedRef.current = true
      store.addBlock('affine:image', { sourceId: blobId, align: 'center' } as never, parent, index)
      scheduleExport()
    }

    async function uploadImages(files: File[]) {
      const active = sessionRef.current
      if (!active || !files.length || propsRef.current.readOnly) return
      if (!propsRef.current.allowAssetUpload) {
        propsRef.current.onError?.('当前引用组权限不允许上传新附件')
        return
      }
      const notePath = propsRef.current.path
      if (!notePath) {
        propsRef.current.onError?.('当前笔记没有路径，无法保存图片')
        return
      }

      for (const file of files) {
        try {
          const form = new FormData()
          form.append('note_path', notePath)
          form.append('file', file)
          const linkedGroupId = propsRef.current.linkedGroupId
          const uploadPath = linkedGroupId
            ? `/linked-groups/${encodeURIComponent(linkedGroupId)}/assets`
            : '/assets'
          const data = await api.upload<{ path: string; url: string }>(uploadPath, form)

          const response = await fetch(data.url)
          if (!response.ok) throw new Error(`读取上传图片失败（${response.status}）`)
          const blob = await response.blob()
          const fileName = data.path.split('/').pop() ?? 'image'
          const fileObject = new File([blob], fileName, {
            type: blob.type || file.type || 'image/png',
          })
          const blobId = await sha256Hex(await blob.arrayBuffer())

          const manager = active.imageAssets.manager
          manager.getAssets().set(blobId, fileObject)
          await manager.writeToBlob(blobId)

          const relative = relativeAssetPath(notePath, data.path)
          for (const key of [relative, data.path, fileName, `./${relative}`]) {
            manager.getPathBlobIdMap().set(key, blobId)
          }
          active.imageAssets.restore.set(fileName, {
            src: relative,
            alt: file.name,
          })

          if (sessionRef.current !== active) return
          insertImageBlock(blobId)
        } catch (error) {
          propsRef.current.onError?.(error instanceof Error ? error.message : '图片上传失败')
        }
      }
    }

    function handlePaste(event: ClipboardEvent) {
      if (propsRef.current.readOnly) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const files = filesFrom(event)
      if (!files.length) return
      event.preventDefault()
      event.stopPropagation()
      void uploadImages(files)
    }

    function handleDrop(event: DragEvent) {
      if (propsRef.current.readOnly) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      const files = filesFrom(event)
      if (!files.length) return
      event.preventDefault()
      event.stopPropagation()
      void uploadImages(files)
    }

    function handleDragOver(event: DragEvent) {
      if (propsRef.current.readOnly) return
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }

    function handleBlockDragStart(event: DragEvent) {
      const host = hostRef.current
      if (!host || !(event.target instanceof Node) || !host.contains(event.target)) return
      if (propsRef.current.readOnly) {
        event.preventDefault()
        return
      }
      if (event.dataTransfer?.types.includes('Files')) return
      draggingBlockRef.current = true
    }

    function handleBlockDragOver(event: DragEvent) {
      const host = hostRef.current
      if (!host) return
      const scope = editorElRef.current ?? host
      const widget =
        (scope.querySelector('affine-drag-handle-widget') as
          | { dragging?: boolean }
          | null) ??
        (document.querySelector('affine-drag-handle-widget') as
          | { dragging?: boolean }
          | null)
      if (!draggingBlockRef.current && !widget?.dragging) return
      const container = scope.querySelector<HTMLElement>('.affine-page-root-block-container')
      const bounds = container?.getBoundingClientRect()
      if (
        !container ||
        !bounds ||
        event.clientX < bounds.left ||
        event.clientX > bounds.right ||
        event.clientY < bounds.top ||
        event.clientY > bounds.bottom
      ) {
        hideDragGuide()
        return
      }
      const target = document.elementFromPoint(event.clientX, event.clientY)
      let block = target?.closest<HTMLElement>('[data-block-id]') ?? null
      if (
        !block ||
        block.tagName === 'AFFINE-NOTE' ||
        !host.contains(block) ||
        !container.contains(block)
      ) {
        const candidates = Array.from(
          container.querySelectorAll<HTMLElement>('[data-block-id]'),
        ).filter(
          (element) =>
            element.tagName !== 'AFFINE-NOTE' && !element.querySelector('[data-block-id]'),
        )
        block =
          candidates.find((element) => {
            const rect = element.getBoundingClientRect()
            return event.clientY >= rect.top && event.clientY <= rect.bottom
          }) ??
          candidates.reduce<HTMLElement | null>((closest, element) => {
            const rect = element.getBoundingClientRect()
            const distance = Math.abs(event.clientY - (rect.top + rect.height / 2))
            if (!closest) return element
            const closestRect = closest.getBoundingClientRect()
            const closestDistance = Math.abs(
              event.clientY - (closestRect.top + closestRect.height / 2),
            )
            return distance < closestDistance ? element : closest
          }, null)
      }
      if (!block || !host.contains(block) || !container.contains(block)) {
        hideDragGuide()
        return
      }
      const rect = block.getBoundingClientRect()
      const top = event.clientY < rect.top + rect.height / 2 ? rect.top : rect.bottom
      showDragGuide(rect.left, top - 1.5, rect.width)
    }

    function handleBlockDragLeave(event: DragEvent) {
      const next = event.relatedTarget
      if (next instanceof Node && hostRef.current?.contains(next)) return
      hideDragGuide()
    }

    function endBlockDrag() {
      draggingBlockRef.current = false
      hideDragGuide()
    }

    function blockItems(): BlockItem[] {
      const scope = editorElRef.current ?? hostRef.current
      if (!scope) return []
      return Array.from(scope.querySelectorAll<HTMLElement>('[data-block-id]'))
        .filter((el) => !el.querySelector('[data-block-id]'))
        .map((el) => {
          const id = el.getAttribute('data-block-id') ?? ''
          const model = sessionRef.current?.store.getModelById(id) as
            | { props?: { text?: BlockText; type?: string } }
            | null
          const type = model?.props?.type ?? ''
          const level = /^h([1-6])$/.exec(type)?.[1]
          return {
            id,
            el,
            text: model?.props?.text?.toString() ?? el.textContent ?? '',
            level: level ? Number(level) : 0,
          }
        })
        .filter((item) => item.id)
    }

    function getScrollContainer(): HTMLElement | null {
      return hostRef.current
    }

    function getOutlinePositions(): OutlinePosition[] {
      const container = hostRef.current
      if (!container) return []
      const base = container.getBoundingClientRect().top
      return blockItems()
        .filter((item) => item.level > 0 && item.level <= 3)
        .map((item) => ({
          level: item.level,
          text: item.text,
          top: item.el.getBoundingClientRect().top - base + container.scrollTop,
        }))
    }

    function focusEditorStart(hideGuide = true) {
      if (hideGuide) setEmptyGuideHidden(true)
      const root =
        editorElRef.current?.querySelector<HTMLElement>('affine-page-root') ??
        hostRef.current?.querySelector<HTMLElement>(
          '.affine-page-viewport:not([aria-hidden="true"]) affine-page-root',
        ) ??
        document.querySelector<HTMLElement>('affine-page-root')
      window.setTimeout(() => root?.focus(), 0)
    }

    function updateGuidePosition() {
      const host = hostRef.current
      if (!host) return
      const target =
        editorElRef.current?.querySelector<HTMLElement>('.inline-editor') ??
        host.querySelector<HTMLElement>(
          '.affine-page-viewport:not([aria-hidden="true"]) .inline-editor',
        )
      if (!target) return
      const hostRect = host.getBoundingClientRect()
      const rect = target.getBoundingClientRect()
      setGuideLeft(Math.max(8, rect.left - hostRect.left - 28))
      setGuideTop(Math.max(8, rect.top - hostRect.top + rect.height + 8))
    }

    function smoothScrollBlock(el: HTMLElement, align: 'center' | 'start') {
      const container = hostRef.current
      cancelSmoothScroll()
      if (!container) {
        el.scrollIntoView({ block: align, behavior: 'auto' })
        return
      }

      const targetScrollTop = () => {
        const hostRect = container.getBoundingClientRect()
        const rect = el.getBoundingClientRect()
        const desiredTop =
          align === 'center' ? (container.clientHeight - rect.height) / 2 : 0
        const currentTop = rect.top - hostRect.top
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight)
        return Math.min(maxScroll, Math.max(0, container.scrollTop + currentTop - desiredTop))
      }
      const easeInOut = (value: number) =>
        value < 0.5
          ? 4 * value * value * value
          : 1 - Math.pow(-2 * value + 2, 3) / 2

      const startTop = container.scrollTop
      const initialTarget = targetScrollTop()
      if (Math.abs(initialTarget - startTop) < 1) return

      programmaticScrollRef.current = true
      const userCancel = () => cancelSmoothScroll()
      const inputs: Array<[string, AddEventListenerOptions]> = [
        ['wheel', { capture: true, passive: true }],
        ['pointerdown', { capture: true }],
        ['touchstart', { capture: true, passive: true }],
        ['keydown', { capture: true }],
      ]
      for (const [type, options] of inputs) {
        window.addEventListener(type, userCancel, options)
      }
      scrollCleanupRef.current = () => {
        for (const [type, options] of inputs) {
          window.removeEventListener(type, userCancel, options)
        }
      }

      let checks = 0
      const finish = () => {
        programmaticScrollRef.current = false
        scrollCleanupRef.current?.()
        scrollCleanupRef.current = null
      }
      const scheduleCheck = () => {
        if (!programmaticScrollRef.current) return
        checks += 1
        const check = () => {
          if (!programmaticScrollRef.current) return
          const host = hostRef.current
          if (!host) return
          const adjusted = targetScrollTop()
          if (Math.abs(adjusted - host.scrollTop) > 4) {
            animateTo(adjusted, 0.55)
            return
          }
          if (checks < 5) {
            checks += 1
            const timer = window.setTimeout(check, 200)
            scrollTimersRef.current.push(timer)
            return
          }
          finish()
        }
        const timer = window.setTimeout(check, 200)
        scrollTimersRef.current.push(timer)
      }

      let runToken = 0
      const animateTo = (target: number, durationScale = 1) => {
        const token = ++runToken
        const from = container.scrollTop
        const delta = target - from
        if (Math.abs(delta) < 1) {
          if (durationScale === 1) scheduleCheck()
          else finish()
          return
        }
        const duration =
          Math.max(240, Math.min(820, 240 + Math.sqrt(Math.abs(delta)) * 14)) *
          durationScale
        const startedAt = performance.now()
        const tick = (now: number) => {
          if (token !== runToken || !programmaticScrollRef.current) return
          const progress = Math.min(1, (now - startedAt) / duration)
          const eased = easeInOut(progress)
          container.scrollTop = from + delta * eased
          if (progress < 1) {
            scrollRafRef.current = requestAnimationFrame(tick)
            return
          }
          scrollRafRef.current = null
          const adjusted = targetScrollTop()
          if (Math.abs(adjusted - container.scrollTop) > 4) {
            animateTo(adjusted, 0.55)
            return
          }
          if (durationScale === 1) scheduleCheck()
          else finish()
        }
        scrollRafRef.current = requestAnimationFrame(tick)
      }

      animateTo(initialTarget)
    }

    function highlightBlock(el: HTMLElement, align: 'center' | 'start' = 'center') {
      el.classList.add('bs-anchor-highlight')
      smoothScrollBlock(el, align)
      window.setTimeout(() => {
        el.classList.remove('bs-anchor-highlight')
      }, 2200)
    }

    async function scrollToLine(
      lineNumber: number,
      align: 'center' | 'start' = 'center',
    ): Promise<boolean> {
      if (!sessionRef.current || lineNumber <= 0) return false
      const lines = propsRef.current.markdown.split(/\r?\n/)
      const raw = lines[lineNumber - 1] ?? ''
      const target = raw
        .trim()
        .replace(/^#{1,6}\s+/, '')
        .replace(/^[-*+]\s+(?:\[[ xX]\]\s+)?/, '')
        .replace(/^>\s*/, '')
        .replace(/^\d+\.\s+/, '')
        .trim()

      const items = blockItems()
      if (!items.length) return false

      if (target) {
        const needle = target.slice(0, Math.min(40, target.length))
        const found =
          items.find((item) => item.text.includes(needle)) ??
          items.find((item) => item.text.includes(target))
        if (found) {
          highlightBlock(found.el, align)
          return true
        }
      }

      const ordinal = lines
        .slice(0, Math.max(0, lineNumber - 1))
        .filter((line) => line.trim()).length
      const fallback = items[Math.min(ordinal, items.length - 1)]
      if (!fallback) return false
      highlightBlock(fallback.el, align)
      return true
    }

    function shouldRebuild(nextMarkdown: string): boolean {
      if (!sessionRef.current) return true
      if (propsRef.current.path !== lastPathRef.current) return true
      if (resolvedTitleRef.current !== lastTitleRef.current) return true
      if (
        (propsRef.current.linkedGroupId ?? undefined) !==
        (activeMetaRef.current?.linkedGroupId ?? undefined)
      ) {
        return true
      }
      return nextMarkdown !== lastExportedRef.current
    }

    function prepareSessionViewport(next: DocumentSession): HTMLDivElement {
      next.host.classList.add('bs-editor-instance')
      next.host.dataset.readonly = propsRef.current.readOnly ? 'true' : 'false'
      next.store.readonly = propsRef.current.readOnly
      const existingParent = next.host.parentElement
      let viewport: HTMLDivElement
      if (
        existingParent instanceof HTMLDivElement &&
        existingParent.classList.contains('affine-page-viewport')
      ) {
        viewport = existingParent
      } else {
        viewport = document.createElement('div')
        viewport.className = 'affine-page-viewport'
        viewport.appendChild(next.host)
      }
      if (!viewport.isConnected && existingParent) {
        resetDisposedHighlighters(next)
      }
      let stack = viewportStackRef.current
      if (!stack || !hostRef.current?.contains(stack)) {
        stack = document.createElement('div')
        stack.className = 'affine-page-viewport-stack'
        hostRef.current?.appendChild(stack)
        viewportStackRef.current = stack
      }
      if (viewport.parentElement !== stack) stack.appendChild(viewport)
      return viewport
    }

    function attachSession(next: DocumentSession, meta: SessionMeta) {
      sessionRef.current = next
      activeMetaRef.current = meta
      lastExportedRef.current = meta.markdown
      lastPathRef.current = meta.path
      lastTitleRef.current = meta.title
      docVersionRef.current = 0
      exportedVersionRef.current = 0
      exportedMarkdownRef.current = meta.markdown
      exportInFlightRef.current = null

      // Y.Doc update is the lowest-level change signal: one event per
      // transaction, covering every block/meta mutation.
      const handleYUpdate = () => {
        if (sessionRef.current !== next) return
        if (propsRef.current.readOnly) return
        userEditedRef.current = true
        docVersionRef.current += 1
        propsRef.current.onChange?.()
        scheduleExport()
      }
      next.doc.spaceDoc.on('update', handleYUpdate)
      disposablesRef.current.push({
        dispose: () => next.doc.spaceDoc.off('update', handleYUpdate),
      })

      const viewport = prepareSessionViewport(next)
      viewport.style.opacity = '1'
      viewport.style.zIndex = '1'
      viewport.removeAttribute('aria-hidden')
      if (hostRef.current) hostRef.current.scrollTop = 0
      viewportResizeObserverRef.current?.observe(viewport)
      const stack = viewportStackRef.current
      const storedHeight = Number(viewport.dataset.contentHeight ?? '')
      if (Number.isFinite(storedHeight) && storedHeight > 0) {
        if (stack) stack.style.height = `${storedHeight}px`
      } else {
        // A brand new session has no cached layout yet; measure once, then
        // subsequent switches reuse the observed height without forcing layout.
        const activeHeight = Math.ceil(
          viewport.getBoundingClientRect().height || viewport.scrollHeight,
        )
        if (activeHeight > 0) {
          viewport.dataset.contentHeight = String(activeHeight)
          if (stack) stack.style.height = `${activeHeight}px`
        } else if (stack) {
          stack.style.height = ''
        }
      }
      activeViewportRef.current = viewport
      editorElRef.current = next.host

      const syncImageAlignment = () => syncImageAlignmentAttributes(next.host, next.store)
      let imageAlignmentFrame = 0
      const scheduleImageAlignmentSync = () => {
        if (imageAlignmentFrame) return
        imageAlignmentFrame = requestAnimationFrame(() => {
          imageAlignmentFrame = 0
          syncImageAlignment()
        })
      }
      const imageAlignmentObserver = new MutationObserver(scheduleImageAlignmentSync)
      imageAlignmentObserver.observe(next.host, { childList: true, subtree: true })
      const imageAlignmentSubscription = next.store.slots.blockUpdated.subscribe((event) => {
        if (event.flavour === 'affine:image') scheduleImageAlignmentSync()
      })
      syncImageAlignment()
      disposablesRef.current.push({
        dispose: () => {
          imageAlignmentObserver.disconnect()
          imageAlignmentSubscription.unsubscribe()
          if (imageAlignmentFrame) cancelAnimationFrame(imageAlignmentFrame)
        },
      })

      const refSlots = next.std.getOptional(RefNodeSlotsProvider)
      if (refSlots) {
        const refSubscription = refSlots.docLinkClicked.subscribe((payload) => {
          openReferenceCard(payload.pageId, payload.event)
        })
        disposablesRef.current.push({ dispose: () => refSubscription.unsubscribe() })
      }

      const host = hostRef.current
      if (host) {
        const ensureCaretVisible = () => {
          if (propsRef.current.readOnly) return
          const selection = window.getSelection()
          let caretRect: DOMRect | null = null
          if (selection && selection.rangeCount > 0) {
            const range = selection.getRangeAt(0)
            const rects = range.getClientRects()
            const last = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect()
            if (last && (last.height > 0 || last.width > 0)) caretRect = last
          }
          if (!caretRect) {
            const active = document.activeElement
            const block =
              active instanceof Element ? active.closest<HTMLElement>('[data-block-id]') : null
            if (block && host.contains(block)) caretRect = block.getBoundingClientRect()
          }
          if (!caretRect) return
          const hostRect = host.getBoundingClientRect()
          const margin = Math.min(48, host.clientHeight * 0.18)
          if (caretRect.bottom > hostRect.bottom - margin) {
            host.scrollTop += caretRect.bottom - (hostRect.bottom - margin)
          } else if (caretRect.top < hostRect.top + margin) {
            host.scrollTop -= hostRect.top + margin - caretRect.top
          }
        }
        const enterScrollHandler = (event: Event) => {
          const keyEvent = event as KeyboardEvent
          if (keyEvent.key !== 'Enter' || keyEvent.isComposing) return
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(ensureCaretVisible)
          })
        }
        const inputHandler = () => {
          if (propsRef.current.readOnly) return
          userEditedRef.current = true
        }
        const editHandler = () => {
          userEditedRef.current = true
          setEmptyGuideHidden(true)
          propsRef.current.onEdit?.()
        }
        const beforeInputHandler = (event: Event) => {
          if (propsRef.current.readOnly) {
            event.preventDefault()
            event.stopPropagation()
            return
          }
          editHandler()
        }
        const cutHandler = (event: Event) => {
          if (propsRef.current.readOnly) {
            event.preventDefault()
            event.stopPropagation()
          }
        }
        const pasteHandler = (event: Event) => handlePaste(event as ClipboardEvent)
        const dropHandler = (event: Event) => handleDrop(event as DragEvent)
        const dragOverHandler = (event: Event) => handleDragOver(event as DragEvent)
        const blockDragStart = (event: Event) => handleBlockDragStart(event as DragEvent)
        const blockDragOver = (event: Event) => handleBlockDragOver(event as DragEvent)
        const blockDragLeave = (event: Event) => handleBlockDragLeave(event as DragEvent)
        const blockDrop = () => endBlockDrag()
        const readonlyKeyHandler = (event: Event) => {
          if (!propsRef.current.readOnly) return
          const keyEvent = event as KeyboardEvent
          const mod = keyEvent.ctrlKey || keyEvent.metaKey
          const key = keyEvent.key.toLowerCase()
          const allowMod = mod && !keyEvent.altKey && ['c', 'a', 'f'].includes(key)
          const allowPlain = [
            'ArrowUp',
            'ArrowDown',
            'ArrowLeft',
            'ArrowRight',
            'PageUp',
            'PageDown',
            'Home',
            'End',
            'Tab',
            'Escape',
            'Shift',
            'Control',
            'Alt',
            'Meta',
          ].includes(keyEvent.key)
          if (allowMod || allowPlain) return
          keyEvent.preventDefault()
          keyEvent.stopPropagation()
          keyEvent.stopImmediatePropagation()
        }
        const readonlyClickHandler = (event: Event) => {
          if (!propsRef.current.readOnly) return
          const target = event.target
          if (target instanceof Element && target.closest('input, textarea, select')) {
            event.preventDefault()
            event.stopPropagation()
            event.stopImmediatePropagation()
          }
        }

        host.addEventListener('pointerdown', inputHandler, true)
        host.addEventListener('keydown', inputHandler, true)
        host.addEventListener('keydown', enterScrollHandler, true)
        host.addEventListener('keydown', readonlyKeyHandler, true)
        host.addEventListener('click', readonlyClickHandler, true)
        host.addEventListener('beforeinput', beforeInputHandler, true)
        host.addEventListener('cut', cutHandler, true)
        host.addEventListener('paste', pasteHandler, true)
        host.addEventListener('drop', dropHandler, true)
        host.addEventListener('dragover', dragOverHandler, true)
        host.addEventListener('dragstart', blockDragStart, true)
        host.addEventListener('dragover', blockDragOver, true)
        host.addEventListener('dragleave', blockDragLeave, true)
        host.addEventListener('drop', blockDrop, true)
        document.addEventListener('dragover', blockDragOver, true)
        document.addEventListener('dragend', blockDrop, true)
        disposablesRef.current.push({
          dispose: () => {
            host.removeEventListener('pointerdown', inputHandler, true)
            host.removeEventListener('keydown', inputHandler, true)
            host.removeEventListener('keydown', enterScrollHandler, true)
            host.removeEventListener('keydown', readonlyKeyHandler, true)
            host.removeEventListener('click', readonlyClickHandler, true)
            host.removeEventListener('beforeinput', beforeInputHandler, true)
            host.removeEventListener('cut', cutHandler, true)
            host.removeEventListener('paste', pasteHandler, true)
            host.removeEventListener('drop', dropHandler, true)
            host.removeEventListener('dragover', dragOverHandler, true)
            host.removeEventListener('dragstart', blockDragStart, true)
            host.removeEventListener('dragover', blockDragOver, true)
            host.removeEventListener('dragleave', blockDragLeave, true)
            host.removeEventListener('drop', blockDrop, true)
            document.removeEventListener('dragover', blockDragOver, true)
            document.removeEventListener('dragend', blockDrop, true)
          },
        })
      }

      // The new viewport is fully rendered and measured before this point.
      // Drop the busy lock in the same task so scrolling/selection is usable
      // immediately, without waiting for React's status commit.
      rootRef.current?.removeAttribute('data-busy')
      setStatus('ready')
      perfMark('editor:session-ready')
      propsRef.current.onReady?.()
      if (isEmptyDocRef.current && !propsRef.current.readOnly) {
        window.setTimeout(updateGuidePosition, 0)
      }
      if (
        propsRef.current.autofocus &&
        isEmptyDocRef.current &&
        !propsRef.current.readOnly
      ) {
        window.setTimeout(() => focusEditorStart(false), 0)
      }
    }

    async function rebuild(nextMarkdown: string) {
      const token = ++buildTokenRef.current
      perfMark('editor:rebuild-start')

      const notePath = propsRef.current.path
      const displayTitle = resolvedTitleRef.current
      const readOnly = propsRef.current.readOnly
      const linkedGroupId = propsRef.current.linkedGroupId
      const meta: SessionMeta = {
        key: '',
        markdown: nextMarkdown,
        path: notePath,
        title: displayTitle,
        readOnly,
        linkedGroupId,
      }
      meta.key = sessionCacheKey(meta)
      const needsReferences = nextMarkdown.toLowerCase().includes('.md')
      let cached = takeCachedSession(meta.key)
      if (cached && !cached.session.host.isConnected) {
        disposeCachedEntry(cached)
        cached = null
      }
      if (cached) {
        userEditedRef.current = false
        setEmptyGuideHidden(false)
        setErrorMessage('')
        detachSession(true)
        perfMark('editor:cache-hit')
        attachSession(cached.session, meta)
        // Cached sessions already contain their rendered reference nodes.
        // Rebind the module-level reference index in the background so the
        // switch does not wait on /docs/refs.
        if (needsReferences) {
          void loadReferences().then((references) => {
            if (token !== buildTokenRef.current || sessionRef.current !== cached.session) {
              return
            }
            setDocumentReferenceIndex(references, notePath)
          })
        }
        perfMeasure('editor:session', 'editor:rebuild-start', 'editor:session-ready')
        return
      }

      setStatus('loading')
      try {
        const runtimePromise = loadRuntime()
        const referencesPromise = needsReferences ? loadReferences() : Promise.resolve([])
        const runtime = await runtimePromise
        if (token !== buildTokenRef.current) return
        const references = await referencesPromise
        if (token !== buildTokenRef.current) return
        const next = await runtime.documentModule.createDocumentSession(
          nextMarkdown,
          notePath,
          displayTitle,
          references,
          {
            readOnly,
            assetUrl: linkedGroupId
              ? (assetPath: string) =>
                  `/api/linked-groups/${encodeURIComponent(linkedGroupId)}/asset?path=${encodeURIComponent(assetPath)}`
              : undefined,
          },
        )
        if (token !== buildTokenRef.current) {
          next.dispose()
          return
        }
        // Render the new session hidden while the previous document stays
        // visible and scrollable. Wait for Lit's first render and a stable
        // layout height before swapping, so the reveal frame is already usable.
        const viewport = prepareSessionViewport(next)
        viewport.style.opacity = '0'
        viewport.style.zIndex = '0'
        viewport.setAttribute('aria-hidden', 'true')
        const revealReady = await waitForSessionLayout(
          next.host,
          viewport,
          () => token === buildTokenRef.current,
        )
        if (!revealReady) {
          next.dispose()
          viewport.remove()
          return
        }
        userEditedRef.current = false
        setEmptyGuideHidden(false)
        setErrorMessage('')
        detachSession(true)
        attachSession(next, meta)
        perfMeasure('editor:session', 'editor:rebuild-start', 'editor:session-ready')
      } catch (error) {
        if (token !== buildTokenRef.current) return
        destroySession()
        setStatus('error')
        const message = error instanceof Error ? error.message : '编辑器初始化失败'
        setErrorMessage(message)
        propsRef.current.onError?.(message)
      }
    }

    useEffect(() => {
      const handleShortcut = (event: KeyboardEvent) => {
        if (event.defaultPrevented || event.isComposing) return
        const session = sessionRef.current
        const host = hostRef.current
        if (!session || !host) return

        const active = document.activeElement
        const targetNode = event.target instanceof Node ? event.target : null
        const editorFocused =
          (active instanceof Node && host.contains(active)) ||
          (targetNode !== null && host.contains(targetNode))

        if (!editorFocused && active instanceof Element) {
          if (
            active.closest(
              'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="combobox"]',
            )
          ) {
            return
          }
        }

        const mod = event.ctrlKey || event.metaKey
        const key = event.key.toLowerCase()
        const plainMod = mod && !event.altKey && !event.shiftKey

        if (plainMod && key === 'z') {
          if (propsRef.current.readOnly) return
          event.preventDefault()
          event.stopPropagation()
          undoDocumentSession(session)
          return
        }

        if (plainMod && key === 'c') {
          if (editorFocused) return
          if (copyDocumentSelection(session)) {
            event.preventDefault()
            event.stopPropagation()
          }
          return
        }

        if (plainMod && key === 'v') {
          if (!editorFocused) {
            host
              .querySelector<HTMLElement>(
                '.affine-page-viewport:not([aria-hidden="true"]) affine-page-root',
              )
              ?.focus()
          }
          return
        }

        if (key === 'delete' && !mod && !event.altKey && !event.shiftKey) {
          if (propsRef.current.readOnly) return
          if (!hasBlockSelection(session)) return
          if (deleteDocumentSelection(session)) {
            event.preventDefault()
            event.stopPropagation()
          }
        }
      }

      window.addEventListener('keydown', handleShortcut, true)
      return () => window.removeEventListener('keydown', handleShortcut, true)
    }, [])

    useEffect(() => {
      mountedRef.current = true
      return () => {
        mountedRef.current = false
        buildTokenRef.current += 1
        clearSessionCache()
        const active = sessionRef.current
        if (
          active &&
          userEditedRef.current &&
          !propsRef.current.readOnly &&
          propsRef.current.onFlushMarkdown
        ) {
          // Keep the session alive until the pending edits are exported so a
          // route change inside the editor's debounce window cannot lose them.
          const pending = exportCurrent()
          propsRef.current.onFlushStart?.(pending)
          void pending
            .then((markdown) => {
              if (typeof markdown === 'string') {
                propsRef.current.onFlushMarkdown?.(markdown)
              }
            })
            .catch(() => undefined)
            .finally(() => detachSession(false))
        } else {
          // The host DOM is being removed; keeping this session cached would
          // reconnect it later and remount BlockSuite lifecycle watchers.
          detachSession(false)
        }
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    useEffect(() => {
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const target = entry.target as HTMLElement
          const height = Math.ceil(
            entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height,
          )
          if (!Number.isFinite(height) || height <= 0) continue
          target.dataset.contentHeight = String(height)
          if (
            activeViewportRef.current === target &&
            viewportStackRef.current
          ) {
            viewportStackRef.current.style.height = `${height}px`
          }
        }
      })
      viewportResizeObserverRef.current = observer
      return () => {
        observer.disconnect()
        viewportResizeObserverRef.current = null
      }
    }, [])

    useEffect(() => {
      const host = hostRef.current
      if (!host) return
      let pointerDown: { x: number; y: number } | null = null
      const handleBlankPointerDown = (event: PointerEvent) => {
        pointerDown = { x: event.clientX, y: event.clientY }
      }
      const handleBlankAreaClick = (event: MouseEvent) => {
        const down = pointerDown
        pointerDown = null
        if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) {
          return
        }
        if (event.defaultPrevented || propsRef.current.readOnly) return
        const session = sessionRef.current
        if (!session) return
        const target = event.target instanceof Element ? event.target : null
        if (!target || !host.contains(target)) return
        const hostRect = host.getBoundingClientRect()
        if (
          event.clientX >= hostRect.left + host.clientWidth ||
          event.clientY >= hostRect.top + host.clientHeight
        ) {
          return
        }
        if (
          target.closest(
            '[data-block-id], affine-page-root, .affine-page-root-block-container, button, input, textarea, select, a, [contenteditable="true"], [role="dialog"], [role="listbox"]',
          )
        ) {
          return
        }
        const note = session.store.getBlocksByFlavour('affine:note').at(-1)?.model
        const last = note?.children.at(-1)
        if (last) {
          const lastElement = session.std.view.getBlock(last.id)
          if (lastElement && event.clientY <= lastElement.getBoundingClientRect().bottom) {
            return
          }
        }
        event.preventDefault()
        event.stopPropagation()
        appendEmptyParagraph(session.std)
      }
      host.addEventListener('pointerdown', handleBlankPointerDown, true)
      host.addEventListener('click', handleBlankAreaClick)
      return () => {
        host.removeEventListener('pointerdown', handleBlankPointerDown, true)
        host.removeEventListener('click', handleBlankAreaClick)
      }
    }, [])

    useEffect(() => {
      const host = hostRef.current
      if (!host) return
      const handleFocusIn = (event: FocusEvent) => {
        const target = event.target
        const activeViewport = activeViewportRef.current
        if (
          !(target instanceof Node) ||
          !activeViewport ||
          activeViewport.contains(target)
        ) {
          return
        }
        activeViewport.querySelector<HTMLElement>('affine-page-root')?.focus()
      }
      host.addEventListener('focusin', handleFocusIn)
      return () => host.removeEventListener('focusin', handleFocusIn)
    }, [])

    useEffect(() => {
      if (!mountedRef.current) return
      if (!shouldRebuild(markdown)) return
      void rebuild(markdown)
      // rebuild is intentionally keyed by these props only.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [path, markdown, resolvedTitle])

    useEffect(() => {
      if (editorElRef.current) {
        editorElRef.current.dataset.readonly = readOnly ? 'true' : 'false'
      }
      if (sessionRef.current) {
        sessionRef.current.store.readonly = readOnly
      }
      if (activeMetaRef.current) {
        activeMetaRef.current.readOnly = readOnly
      }
    }, [readOnly])

    useEffect(() => {
      const handleResize = () => {
        if (isEmptyDocRef.current && !emptyGuideHidden) updateGuidePosition()
      }
      window.addEventListener('resize', handleResize)
      return () => window.removeEventListener('resize', handleResize)
    }, [emptyGuideHidden])

    useImperativeHandle(
      ref,
      (): EditorHandle => ({
        exportMarkdown: exportCurrent,
        scrollToLine,
        getScrollContainer,
        getOutlinePositions,
      }),
      // Methods read session and props through refs; the handle stays stable.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [],
    )

    return (
      <div
        ref={rootRef}
        className="bs-editor notranslate"
        translate="no"
        data-readonly={readOnly ? 'true' : 'false'}
        data-busy={status !== 'ready' ? 'true' : undefined}
      >
        <div ref={hostRef} className="bs-editor-host" />
        {(switching || (status === 'loading' && Boolean(sessionRef.current))) &&
        status !== 'error' ? (
          <div className="bs-editor-loading-overlay" role="status" aria-live="polite">
            <div className="bs-editor-loading-card">
              <span className="bs-editor-loading-spinner" aria-hidden="true" />
              <span>正在加载文档…</span>
            </div>
          </div>
        ) : null}
        {status === 'ready' && isEmptyDoc && !emptyGuideHidden && !readOnly ? (
          <div
            className="bs-empty-guide"
            style={{ left: `${guideLeft}px`, top: `${guideTop}px` }}
          >
            <span className="bs-empty-guide-title">开始撰写这篇文档</span>
            <span className="bs-empty-guide-hint">直接输入，或输入 / 唤起命令</span>
          </div>
        ) : null}

        <DocumentCardPopoverContainer
          open={cardOpen}
          x={cardX}
          y={cardY}
          refId={cardRefId}
          onClose={() => setCardOpen(false)}
        />

        {status !== 'ready' && !sessionRef.current ? (
          <div
            className={
              status === 'error'
                ? 'bs-editor-state'
                : 'bs-editor-state bs-editor-state-loading'
            }
            role="status"
          >
            {status === 'error' ? (
              <>
                <p className="bs-editor-state-text bs-editor-state-error">
                  {errorMessage || '编辑器初始化失败'}
                </p>
                <button
                  type="button"
                  className="ui-button ui-button-secondary"
                  onClick={() => void rebuild(propsRef.current.markdown)}
                >
                  重试
                </button>
              </>
            ) : (
              <DocumentSkeleton
                label={status === 'loading' ? '正在加载编辑器…' : '准备中…'}
              />
            )}
          </div>
        ) : null}
      </div>
    )
  },
)
