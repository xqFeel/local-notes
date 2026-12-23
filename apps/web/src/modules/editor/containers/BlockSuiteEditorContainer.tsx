import '@local-notes/editor/theme.css'
import '@toeverything/theme/style.css'
import '@toeverything/theme/fonts.css'
import 'katex/dist/katex.min.css'

import { RefNodeSlotsProvider } from '@blocksuite/affine-inline-reference'
import { TextSelection } from '@blocksuite/std'
import { api, relativeAssetPath } from '@local-notes/shared'
import { DocumentSkeleton } from '@local-notes/ui'
import {
  copyDocumentSelection,
  deleteDocumentSelection,
  hasBlockSelection,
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

const SESSION_CACHE_LIMIT = 3
const SESSION_CACHE_TTL_MS = 5 * 60_000
const sessionCache = new Map<string, CachedSessionEntry>()

function sweepSessionCache(now = Date.now()): void {
  for (const [key, entry] of sessionCache) {
    if (now - entry.at > SESSION_CACHE_TTL_MS) {
      sessionCache.delete(key)
      entry.session.dispose()
    }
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
      existing.session.dispose()
    }
  }
  sessionCache.set(entry.key, entry)
  while (sessionCache.size > SESSION_CACHE_LIMIT) {
    const oldestKey = sessionCache.keys().next().value
    if (oldestKey === undefined) break
    const oldest = sessionCache.get(oldestKey)
    sessionCache.delete(oldestKey)
    oldest?.session.dispose()
  }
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
  return Array.from(transfer.files).filter((file) => file.type.startsWith('image/'))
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
  exportDelay?: number
  onUpdateMarkdown?: (markdown: string) => void
  onEdit?: () => void
  onChange?: () => void
  onReady?: () => void
  onError?: (message: string) => void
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
      exportDelay = 800,
      onUpdateMarkdown,
      onEdit,
      onChange,
      onReady,
      onError,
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
    const buildTokenRef = useRef(0)
    const sessionRef = useRef<DocumentSession | null>(null)
    const activeMetaRef = useRef<SessionMeta | null>(null)
    const editorElRef = useRef<HTMLElement | null>(null)
    const disposablesRef = useRef<Array<{ dispose: () => void }>>([])
    const draggingBlockRef = useRef(false)
    const dragGuideRef = useRef<HTMLDivElement | null>(null)
    const scrollTimersRef = useRef<number[]>([])
    const scrollCleanupRef = useRef<(() => void) | null>(null)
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

    function releaseSmoothScroll() {
      programmaticScrollRef.current = false
      scrollCleanupRef.current?.()
      scrollCleanupRef.current = null
    }

    function cancelSmoothScroll() {
      for (const timer of scrollTimersRef.current) window.clearTimeout(timer)
      scrollTimersRef.current = []
      if (programmaticScrollRef.current) {
        programmaticScrollRef.current = false
        const host = hostRef.current
        if (host) {
          // Replace the browser's smooth scroll animation with a direct
          // placement at the current offset so the next wheel input starts
          // from where the user actually is, without being pulled back.
          host.scrollTo({ top: host.scrollTop, behavior: 'auto' })
        }
      }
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
      editorElRef.current?.remove()
      editorElRef.current = null
      hostRef.current?.replaceChildren()
      sessionRef.current = null
      activeMetaRef.current = null
      if (!active) return
      if (cacheForReuse && meta && cleanForCache) {
        const readOnlyNow = propsRef.current.readOnly
        const linkedGroupIdNow = propsRef.current.linkedGroupId
        putCachedSession({
          key: sessionCacheKey({
            markdown: meta.markdown,
            path: meta.path,
            title: meta.title,
            readOnly: readOnlyNow,
            linkedGroupId: linkedGroupIdNow,
          }),
          session: active,
          markdown: meta.markdown,
          path: meta.path,
          title: meta.title,
          readOnly: readOnlyNow,
          linkedGroupId: linkedGroupIdNow,
          at: Date.now(),
        })
      } else {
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
      store.addBlock('affine:image', { sourceId: blobId }, parent, index)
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
      const widget = document.querySelector('affine-drag-handle-widget') as
        | { dragging?: boolean }
        | null
      if (!draggingBlockRef.current && !widget?.dragging) return
      const container = host.querySelector<HTMLElement>('.affine-page-root-block-container')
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
      const host = hostRef.current
      if (!host) return []
      return Array.from(host.querySelectorAll<HTMLElement>('[data-block-id]'))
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
        document.querySelector<HTMLElement>('affine-page-root')
      window.setTimeout(() => root?.focus(), 0)
    }

    function updateGuidePosition() {
      const host = hostRef.current
      if (!host) return
      const target = host.querySelector<HTMLElement>('.inline-editor')
      if (!target) return
      const hostRect = host.getBoundingClientRect()
      const rect = target.getBoundingClientRect()
      setGuideLeft(Math.max(8, rect.left - hostRect.left - 28))
      setGuideTop(Math.max(8, rect.top - hostRect.top + rect.height + 8))
    }

    function smoothScrollBlock(el: HTMLElement, align: 'center' | 'start') {
      const container = hostRef.current
      cancelSmoothScroll()

      const alignToTarget = () => {
        programmaticScrollRef.current = true
        el.scrollIntoView({ block: align, behavior: 'smooth' })
      }

      // Let the browser own the smooth scroll; native user wheel/touch input
      // interrupts it cleanly when we explicitly cancel the animation.
      if (!container) {
        el.scrollIntoView({ block: align, behavior: 'smooth' })
        return
      }
      alignToTarget()

      // Lazy code previews can grow the document while the smooth scroll is in
      // flight. Re-align only while layout height changes; stop immediately
      // once the user takes over with any scroll input.
      const startedAt = performance.now()
      let lastHeight = container.scrollHeight
      const check = () => {
        const host = hostRef.current
        if (!host) return
        if (host.scrollHeight !== lastHeight) {
          lastHeight = host.scrollHeight
          const hostRect = host.getBoundingClientRect()
          const rect = el.getBoundingClientRect()
          const desiredTop =
            align === 'center' ? (host.clientHeight - rect.height) / 2 : 0
          const currentTop = rect.top - hostRect.top
          if (Math.abs(currentTop - desiredTop) > 4) alignToTarget()
        }
        if (performance.now() - startedAt < 1400) {
          const timer = window.setTimeout(check, 220)
          scrollTimersRef.current.push(timer)
        } else {
          releaseSmoothScroll()
        }
      }
      const firstTimer = window.setTimeout(check, 220)
      scrollTimersRef.current.push(firstTimer)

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
      return nextMarkdown !== lastExportedRef.current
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

      const subscription = next.store.slots.blockUpdated.subscribe(() => {
        if (!propsRef.current.readOnly) {
          docVersionRef.current += 1
          scheduleExport()
        }
      })
      disposablesRef.current.push({ dispose: () => subscription.unsubscribe() })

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

      next.host.classList.add('bs-editor-instance')
      next.host.dataset.readonly = propsRef.current.readOnly ? 'true' : 'false'
      next.store.readonly = propsRef.current.readOnly
      resetDisposedHighlighters(next)
      const viewport = document.createElement('div')
      viewport.className = 'affine-page-viewport'
      viewport.appendChild(next.host)
      hostRef.current?.appendChild(viewport)
      editorElRef.current = next.host

      const refSlots = next.std.getOptional(RefNodeSlotsProvider)
      if (refSlots) {
        const refSubscription = refSlots.docLinkClicked.subscribe((payload) => {
          openReferenceCard(payload.pageId, payload.event)
        })
        disposablesRef.current.push({ dispose: () => refSubscription.unsubscribe() })
      }

      const host = hostRef.current
      if (host) {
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

      setStatus('ready')
      perfMark('editor:session-ready')
      propsRef.current.onReady?.()
      window.setTimeout(updateGuidePosition, 0)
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
      destroySession()
      userEditedRef.current = false
      setEmptyGuideHidden(false)
      setErrorMessage('')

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
      const cached = takeCachedSession(meta.key)
      if (cached) {
        setStatus('loading')
        const references = needsReferences ? await loadReferences() : []
        if (token !== buildTokenRef.current) {
          putCachedSession(cached)
          return
        }
        // Cached sessions skip createDocumentSession; rebind the module-level
        // reference index so relative link export uses this document's path.
        setDocumentReferenceIndex(references, notePath)
        perfMark('editor:cache-hit')
        attachSession(cached.session, meta)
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
          linkedGroupId
            ? {
                assetUrl: (assetPath: string) =>
                  `/api/linked-groups/${encodeURIComponent(linkedGroupId)}/asset?path=${encodeURIComponent(assetPath)}`,
              }
            : undefined,
        )
        if (token !== buildTokenRef.current) {
          next.dispose()
          return
        }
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
            host.querySelector<HTMLElement>('affine-page-root')?.focus()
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
        detachSession(true)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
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
      <div className="bs-editor" data-readonly={readOnly ? 'true' : 'false'}>
        <div ref={hostRef} className="bs-editor-host" />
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

        {status !== 'ready' ? (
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
