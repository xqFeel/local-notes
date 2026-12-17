import '@custom-notes/editor/theme.css'
import '@toeverything/theme/style.css'
import '@toeverything/theme/fonts.css'
import 'katex/dist/katex.min.css'

import { RefNodeSlotsProvider } from '@blocksuite/affine-inline-reference'
import { TextSelection } from '@blocksuite/std'
import { api, relativeAssetPath } from '@custom-notes/shared'
import type { DocumentSession } from '@custom-notes/editor'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { DocumentCardPopoverContainer } from '@/modules/doc-preview'
import type { EditorHandle, OutlinePosition } from './types'
import '../editor.css'

type DocumentModule = typeof import('@custom-notes/editor')

interface Runtime {
  documentModule: DocumentModule
}

const RUNTIME_KEY = '__customNotesBlockSuiteRuntime'
type RuntimeWindow = Window & { [RUNTIME_KEY]?: Promise<Runtime> }

function loadRuntime(): Promise<Runtime> {
  const target = window as RuntimeWindow
  if (!target[RUNTIME_KEY]) {
    target[RUNTIME_KEY] = (async () => {
      const documentModule = await import('@custom-notes/editor')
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
    const editorElRef = useRef<HTMLElement | null>(null)
    const disposablesRef = useRef<Array<{ dispose: () => void }>>([])
    const draggingBlockRef = useRef(false)
    const dragGuideRef = useRef<HTMLDivElement | null>(null)
    const scrollAnimationRef = useRef<number | null>(null)
    const scrollCleanupRef = useRef<(() => void) | null>(null)
    const userEditedRef = useRef(false)
    const exportTimerRef = useRef<number | undefined>(undefined)
    const lastExportedRef = useRef('')
    const lastPathRef = useRef('')
    const lastTitleRef = useRef('')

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
      if (scrollAnimationRef.current !== null) {
        window.cancelAnimationFrame(scrollAnimationRef.current)
        scrollAnimationRef.current = null
      }
      scrollCleanupRef.current?.()
      scrollCleanupRef.current = null
    }

    function destroySession() {
      cancelSmoothScroll()
      clearExportTimer()
      for (const disposable of disposablesRef.current) disposable.dispose()
      disposablesRef.current = []
      hideDragGuide()
      editorElRef.current?.remove()
      editorElRef.current = null
      hostRef.current?.replaceChildren()
      const active = sessionRef.current
      sessionRef.current = null
      active?.dispose()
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
      const runtime = await loadRuntime()
      const next = await runtime.documentModule.exportSessionMarkdown(active)
      if (sessionRef.current === active) lastExportedRef.current = next
      return next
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

    async function loadReferences(): Promise<
      Array<{ note_id: string; path: string; title: string }>
    > {
      try {
        const data = await api.get<{
          items: Array<{ note_id: string; path: string; title: string }>
        }>('/docs/refs')
        return data.items
      } catch {
        return []
      }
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
      if (!active) return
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
      if (!active || !files.length) return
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
          const data = await api.upload<{ path: string; url: string }>('/assets', form)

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
      const files = filesFrom(event)
      if (!files.length) return
      event.preventDefault()
      event.stopPropagation()
      void uploadImages(files)
    }

    function handleDrop(event: DragEvent) {
      const files = filesFrom(event)
      if (!files.length) return
      event.preventDefault()
      event.stopPropagation()
      void uploadImages(files)
    }

    function handleDragOver(event: DragEvent) {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }

    function handleBlockDragStart(event: DragEvent) {
      const host = hostRef.current
      if (!host || !(event.target instanceof Node) || !host.contains(event.target)) return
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
      if (!container) {
        el.scrollIntoView({ block: align, behavior: 'smooth' })
        return
      }

      cancelSmoothScroll()
      const startedAt = performance.now()
      let lastFrame = startedAt
      let stableSince = startedAt

      const targetFor = () => {
        const containerRect = container.getBoundingClientRect()
        const rect = el.getBoundingClientRect()
        const contentTop = rect.top - containerRect.top + container.scrollTop
        const offset =
          align === 'center' ? Math.max(0, (container.clientHeight - rect.height) / 2) : 0
        return contentTop - offset
      }

      const userCancel = () => cancelSmoothScroll()
      container.addEventListener('wheel', userCancel, { passive: true, once: true })
      container.addEventListener('pointerdown', userCancel, { once: true })
      container.addEventListener('touchstart', userCancel, { passive: true, once: true })
      scrollCleanupRef.current = () => {
        container.removeEventListener('wheel', userCancel)
        container.removeEventListener('pointerdown', userCancel)
        container.removeEventListener('touchstart', userCancel)
      }

      const frame = () => {
        const now = performance.now()
        const dt = Math.min(50, now - lastFrame)
        lastFrame = now
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight)
        const target = Math.min(Math.max(0, targetFor()), maxScroll)
        const current = container.scrollTop
        const diff = target - current

        if (Math.abs(diff) < 0.5) {
          container.scrollTop = target
          // Lazy code previews can grow the document while scrolling reaches them.
          // Keep following the target briefly so one click settles at the target.
          if (now - stableSince > 1200 || now - startedAt > 4500) {
            scrollAnimationRef.current = null
            scrollCleanupRef.current?.()
            scrollCleanupRef.current = null
            return
          }
        } else {
          stableSince = now
          const factor = 1 - Math.exp(-dt / 80)
          container.scrollTop = current + diff * factor
        }
        scrollAnimationRef.current = window.requestAnimationFrame(frame)
      }
      scrollAnimationRef.current = window.requestAnimationFrame(frame)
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

    async function rebuild(nextMarkdown: string) {
      const token = ++buildTokenRef.current
      destroySession()
      userEditedRef.current = false
      setEmptyGuideHidden(false)
      setStatus('loading')
      setErrorMessage('')

      try {
        const runtimePromise = loadRuntime()
        const referencesPromise = loadReferences()
        const runtime = await runtimePromise
        if (token !== buildTokenRef.current) return

        const references = await referencesPromise
        const { path: notePath } = propsRef.current
        const displayTitle = resolvedTitleRef.current
        const next = await runtime.documentModule.createDocumentSession(
          nextMarkdown,
          notePath,
          displayTitle,
          references,
        )
        if (token !== buildTokenRef.current) {
          next.dispose()
          return
        }

        sessionRef.current = next
        lastExportedRef.current = nextMarkdown
        lastPathRef.current = notePath
        lastTitleRef.current = displayTitle

        const subscription = next.store.slots.blockUpdated.subscribe(() => {
          scheduleExport()
        })
        disposablesRef.current.push({ dispose: () => subscription.unsubscribe() })

        // Y.Doc update is the lowest-level change signal: one event per
        // transaction, covering every block/meta mutation.
        const handleYUpdate = () => {
          if (sessionRef.current !== next) return
          userEditedRef.current = true
          propsRef.current.onChange?.()
          scheduleExport()
        }
        next.doc.spaceDoc.on('update', handleYUpdate)
        disposablesRef.current.push({
          dispose: () => next.doc.spaceDoc.off('update', handleYUpdate),
        })

        next.host.classList.add('bs-editor-instance')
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
            userEditedRef.current = true
          }
          const editHandler = () => {
            userEditedRef.current = true
            setEmptyGuideHidden(true)
            propsRef.current.onEdit?.()
          }
          const pasteHandler = (event: Event) => handlePaste(event as ClipboardEvent)
          const dropHandler = (event: Event) => handleDrop(event as DragEvent)
          const dragOverHandler = (event: Event) => handleDragOver(event as DragEvent)
          const blockDragStart = (event: Event) => handleBlockDragStart(event as DragEvent)
          const blockDragOver = (event: Event) => handleBlockDragOver(event as DragEvent)
          const blockDragLeave = (event: Event) => handleBlockDragLeave(event as DragEvent)
          const blockDrop = () => endBlockDrag()

          host.addEventListener('pointerdown', inputHandler, true)
          host.addEventListener('keydown', inputHandler, true)
          host.addEventListener('beforeinput', editHandler, true)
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
              host.removeEventListener('beforeinput', editHandler, true)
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
        propsRef.current.onReady?.()
        window.setTimeout(updateGuidePosition, 0)
        if (propsRef.current.autofocus && isEmptyDocRef.current) {
          window.setTimeout(() => focusEditorStart(false), 0)
        }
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
      mountedRef.current = true
      return () => {
        mountedRef.current = false
        buildTokenRef.current += 1
        destroySession()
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
      <div className="bs-editor">
        <div ref={hostRef} className="bs-editor-host" />
        {status === 'ready' && isEmptyDoc && !emptyGuideHidden ? (
          <div
            className="bs-empty-guide"
            style={{ left: `${guideLeft}px`, top: `${guideTop}px` }}
          >
            <span className="bs-empty-guide-title">快来撰写你的文档吧 ✨</span>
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
          <div className="bs-editor-state" role="status">
            {status === 'loading' ? (
              <p className="bs-editor-state-text">正在加载编辑器…</p>
            ) : status === 'error' ? (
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
              <p className="bs-editor-state-text">准备中…</p>
            )}
          </div>
        ) : null}
      </div>
    )
  },
)
