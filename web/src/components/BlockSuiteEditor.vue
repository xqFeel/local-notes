<script setup lang="ts">
import '@toeverything/theme/style.css'
import '@toeverything/theme/fonts.css'
import 'katex/dist/katex.min.css'
import '@/editor/blocksuite/theme.css'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { TextSelection } from '@blocksuite/std'

import { api } from '@/api/client'
import type { DocumentSession, WikiLinkParts } from '@/editor/blocksuite/document'
import { relativeAssetPath } from '@/utils/paths'

type DocumentModule = typeof import('@/editor/blocksuite/document')

interface Runtime {
  documentModule: DocumentModule
}

const RUNTIME_KEY = '__customNotesBlockSuiteRuntime'
type RuntimeWindow = Window & { [RUNTIME_KEY]?: Promise<Runtime> }

const props = withDefaults(
  defineProps<{
    markdown: string
    path?: string
    title?: string
    autofocus?: boolean
    exportDelay?: number
  }>(),
  {
    path: '',
    title: '',
    autofocus: false,
    exportDelay: 800,
  },
)

const emit = defineEmits<{
  'update:markdown': [markdown: string]
  'open-wiki-link': [link: WikiLinkParts]
  'block-key-change': [key: string | null]
  ready: []
  error: [message: string]
}>()

const host = ref<HTMLDivElement | null>(null)
const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const errorMessage = ref('')

let mounted = false
let buildToken = 0
let session: DocumentSession | null = null
let editor: HTMLElement | null = null
let disposables: Array<{ dispose: () => void }> = []
let hostClickHandler: ((event: MouseEvent) => void) | null = null
let hostInputHandler: (() => void) | null = null
let hostPasteHandler: ((event: ClipboardEvent) => void) | null = null
let hostDropHandler: ((event: DragEvent) => void) | null = null
let hostDragOverHandler: ((event: DragEvent) => void) | null = null
let hostDragStartHandler: ((event: DragEvent) => void) | null = null
let hostBlockDragOverHandler: ((event: DragEvent) => void) | null = null
let hostBlockDragLeaveHandler: ((event: DragEvent) => void) | null = null
let hostBlockDropHandler: ((event: DragEvent) => void) | null = null
let documentDragOverHandler: ((event: DragEvent) => void) | null = null
let documentDragEndHandler: (() => void) | null = null
let dragGuide: HTMLDivElement | null = null
let draggingBlock = false
let selectionHandler: (() => void) | null = null
let selectionTimer: number | undefined
let lastBlockKey: string | null = null
let userEdited = false
let exportTimer: number | undefined
let lastExported = ''
let lastPath = ''
let lastTitle = ''

const resolvedTitle = computed(() => {
  const explicit = props.title.trim()
  if (explicit) return explicit
  const name = props.path.split('/').pop() ?? ''
  return name.replace(/\.(md|markdown)$/i, '').trim() || '未命名'
})

function loadRuntime(): Promise<Runtime> {
  const target = window as RuntimeWindow
  if (!target[RUNTIME_KEY]) {
    target[RUNTIME_KEY] = (async () => {
      const documentModule = await import('@/editor/blocksuite/document')
      return { documentModule }
    })().catch((error: unknown) => {
      delete target[RUNTIME_KEY]
      throw error
    })
  }
  return target[RUNTIME_KEY]
}

function clearExportTimer() {
  window.clearTimeout(exportTimer)
  exportTimer = undefined
}

function destroySession() {
  clearExportTimer()
  for (const disposable of disposables) {
    disposable.dispose()
  }
  disposables = []

  if (hostClickHandler) {
    host.value?.removeEventListener('click', hostClickHandler, true)
    hostClickHandler = null
  }
  if (hostInputHandler) {
    host.value?.removeEventListener('pointerdown', hostInputHandler, true)
    host.value?.removeEventListener('keydown', hostInputHandler, true)
    hostInputHandler = null
  }
  if (selectionHandler) {
    document.removeEventListener('selectionchange', selectionHandler)
    selectionHandler = null
  }
  if (hostPasteHandler) {
    host.value?.removeEventListener('paste', hostPasteHandler, true)
    hostPasteHandler = null
  }
  if (hostDropHandler) {
    host.value?.removeEventListener('drop', hostDropHandler, true)
    hostDropHandler = null
  }
  if (hostDragOverHandler) {
    host.value?.removeEventListener('dragover', hostDragOverHandler, true)
    hostDragOverHandler = null
  }
  if (hostDragStartHandler) {
    host.value?.removeEventListener('dragstart', hostDragStartHandler, true)
    hostDragStartHandler = null
  }
  if (hostBlockDragOverHandler) {
    host.value?.removeEventListener('dragover', hostBlockDragOverHandler, true)
    hostBlockDragOverHandler = null
  }
  if (hostBlockDragLeaveHandler) {
    host.value?.removeEventListener('dragleave', hostBlockDragLeaveHandler, true)
    hostBlockDragLeaveHandler = null
  }
  if (hostBlockDropHandler) {
    host.value?.removeEventListener('drop', hostBlockDropHandler, true)
    hostBlockDropHandler = null
  }
  if (documentDragOverHandler) {
    document.removeEventListener('dragover', documentDragOverHandler, true)
    documentDragOverHandler = null
  }
  if (documentDragEndHandler) {
    document.removeEventListener('dragend', documentDragEndHandler, true)
    documentDragEndHandler = null
  }
  hideDragGuide()
  window.clearTimeout(selectionTimer)

  editor?.remove()
  editor = null
  host.value?.replaceChildren()

  const active = session
  session = null
  active?.dispose()
}

function scheduleExport() {
  if (!session || !userEdited) return
  clearExportTimer()
  exportTimer = window.setTimeout(() => {
    void emitExport()
  }, props.exportDelay)
}

async function exportCurrent(): Promise<string> {
  const active = session
  if (!active) return props.markdown
  const runtime = await loadRuntime()
  return runtime.documentModule.exportSessionMarkdown(active)
}

async function emitExport() {
  const active = session
  if (!active) return

  try {
    const markdown = await exportCurrent()
    if (session !== active) return
    lastExported = markdown
    emit('update:markdown', markdown)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Markdown 导出失败'
    errorMessage.value = message
    emit('error', message)
  }
}

async function rebuild(markdown: string) {
  const token = ++buildToken
  destroySession()
  userEdited = false
  status.value = 'loading'
  errorMessage.value = ''

  try {
    const runtime = await loadRuntime()
    if (token !== buildToken) return

    const next = await runtime.documentModule.createDocumentSession(
      markdown,
      props.path,
      resolvedTitle.value,
    )
    if (token !== buildToken) {
      next.dispose()
      return
    }

    session = next
    lastExported = markdown
    lastPath = props.path
    lastTitle = resolvedTitle.value

    const subscription = next.store.slots.blockUpdated.subscribe(() => {
      scheduleExport()
    })
    disposables.push({ dispose: () => subscription.unsubscribe() })

    next.host.classList.add('bs-editor-instance')
    const viewport = document.createElement('div')
    viewport.className = 'affine-page-viewport'
    viewport.appendChild(next.host)

    host.value?.appendChild(viewport)
    editor = next.host

    if (host.value) {
      hostClickHandler = handleHostClick
      host.value.addEventListener('click', hostClickHandler, true)

      hostInputHandler = () => {
        userEdited = true
      }
      host.value.addEventListener('pointerdown', hostInputHandler, true)
      host.value.addEventListener('keydown', hostInputHandler, true)

      selectionHandler = handleSelectionChange
      document.addEventListener('selectionchange', selectionHandler)

      hostPasteHandler = handlePaste
      hostDropHandler = handleDrop
      hostDragOverHandler = handleDragOver
      host.value.addEventListener('paste', hostPasteHandler, true)
      host.value.addEventListener('drop', hostDropHandler, true)
      host.value.addEventListener('dragover', hostDragOverHandler, true)

      hostDragStartHandler = handleBlockDragStart
      hostBlockDragOverHandler = handleBlockDragOver
      hostBlockDragLeaveHandler = handleBlockDragLeave
      hostBlockDropHandler = endBlockDrag
      documentDragOverHandler = handleBlockDragOver
      documentDragEndHandler = endBlockDrag
      host.value.addEventListener('dragstart', hostDragStartHandler, true)
      host.value.addEventListener('dragover', hostBlockDragOverHandler, true)
      host.value.addEventListener('dragleave', hostBlockDragLeaveHandler, true)
      host.value.addEventListener('drop', hostBlockDropHandler, true)
      document.addEventListener('dragover', documentDragOverHandler, true)
      document.addEventListener('dragend', documentDragEndHandler, true)
    }
    lastBlockKey = null
    emit('block-key-change', null)
    status.value = 'ready'
    emit('ready')
  } catch (error) {
    if (token !== buildToken) return
    destroySession()
    status.value = 'error'
    errorMessage.value = error instanceof Error ? error.message : '编辑器初始化失败'
    emit('error', errorMessage.value)
  }
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

function filesFrom(event: ClipboardEvent | DragEvent): File[] {
  const transfer =
    event instanceof ClipboardEvent ? event.clipboardData : event.dataTransfer
  if (!transfer) return []
  return Array.from(transfer.files).filter((file) =>
    file.type.startsWith('image/'),
  )
}

function insertImageBlock(blobId: string) {
  if (!session) return
  const store = session.store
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

  userEdited = true
  store.addBlock('affine:image', { sourceId: blobId }, parent, index)
  scheduleExport()
}

async function uploadImages(files: File[]) {
  const active = session
  if (!active || !files.length) return
  if (!props.path) {
    emit('error', '当前笔记没有路径，无法保存图片')
    return
  }

  for (const file of files) {
    try {
      const form = new FormData()
      form.append('note_path', props.path)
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

      const relative = relativeAssetPath(props.path, data.path)
      for (const key of [relative, data.path, fileName, `./${relative}`]) {
        manager.getPathBlobIdMap().set(key, blobId)
      }
      active.imageAssets.restore.set(fileName, {
        src: relative,
        alt: file.name,
      })

      if (session !== active) return
      insertImageBlock(blobId)
    } catch (error) {
      emit(
        'error',
        error instanceof Error ? error.message : '图片上传失败',
      )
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

function hideDragGuide() {
  dragGuide?.remove()
  dragGuide = null
}

function showDragGuide(left: number, top: number, width: number) {
  if (!dragGuide) {
    dragGuide = document.createElement('div')
    dragGuide.className = 'bs-drag-guide'
    document.body.append(dragGuide)
  }
  dragGuide.style.left = `${Math.max(0, left)}px`
  dragGuide.style.top = `${Math.max(0, top)}px`
  dragGuide.style.width = `${Math.max(0, width)}px`
}

function handleBlockDragStart(event: DragEvent) {
  if (!host.value || !(event.target instanceof Node) || !host.value.contains(event.target)) return
  if (event.dataTransfer?.types.includes('Files')) return
  draggingBlock = true
}

function handleBlockDragOver(event: DragEvent) {
  if (!host.value) return
  const widget = document.querySelector('affine-drag-handle-widget') as
    | { dragging?: boolean }
    | null
  if (!draggingBlock && !widget?.dragging) return
  const target = document.elementFromPoint(event.clientX, event.clientY)
  let block = target?.closest<HTMLElement>('[data-block-id]') ?? null
  if (!block || block.tagName === 'AFFINE-NOTE' || !host.value.contains(block)) {
    const candidates = Array.from(
      host.value.querySelectorAll<HTMLElement>('[data-block-id]'),
    ).filter(
      (element) =>
        element.tagName !== 'AFFINE-NOTE' &&
        !element.querySelector('[data-block-id]'),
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
  if (!block || !host.value.contains(block)) {
    hideDragGuide()
    return
  }
  const rect = block.getBoundingClientRect()
  const top =
    event.clientY < rect.top + rect.height / 2 ? rect.top : rect.bottom
  showDragGuide(rect.left, top - 1.5, rect.width)
}

function handleBlockDragLeave(event: DragEvent) {
  const next = event.relatedTarget
  if (next instanceof Node && host.value?.contains(next)) return
  hideDragGuide()
}

function endBlockDrag() {
  draggingBlock = false
  hideDragGuide()
}

function handleSelectionChange() {
  if (!session) return
  window.clearTimeout(selectionTimer)
  selectionTimer = window.setTimeout(() => {
    const id = currentBlockId()
    const model = id
      ? (session?.store.getModelById(id) as { props?: { text?: BlockText } } | null)
      : null
    const text = model?.props?.text?.toString() ?? ''
    const key = /\^([A-Za-z0-9-]+)\s*$/.exec(text)?.[1] ?? null
    if (key === lastBlockKey) return
    lastBlockKey = key
    emit('block-key-change', key)
  }, 60)
}

function parseWikiHref(href: string): WikiLinkParts | null {
  if (!href.startsWith('wiki:')) return null
  let inner: string
  try {
    inner = decodeURIComponent(href.slice('wiki:'.length))
  } catch {
    inner = href.slice('wiki:'.length)
  }
  if (!inner.trim()) return null
  const [beforeAlias, aliasPart] = inner.split('|', 2)
  const alias = aliasPart?.trim() || null
  const hash = beforeAlias.indexOf('#')
  return {
    inner,
    target: (hash >= 0 ? beforeAlias.slice(0, hash) : beforeAlias).trim(),
    anchor: hash >= 0 ? beforeAlias.slice(hash + 1).trim() : '',
    alias,
  }
}

function handleHostClick(event: MouseEvent) {
  const target = event.target
  if (!(target instanceof Element)) return

  const href = target.closest('a')?.getAttribute('href') ?? ''
  if (!href.startsWith('wiki:')) return

  const link = parseWikiHref(href)
  if (!link) return

  event.preventDefault()
  event.stopPropagation()
  emit('open-wiki-link', link)
}

interface BlockText {
  length: number
  toString: () => string
  insert: (content: string, index: number) => void
}

function currentBlockId(): string | null {
  const selected = session?.std.selection.find(TextSelection)
  if (selected?.blockId) return selected.blockId

  const active = document.activeElement
  if (!(active instanceof Element)) return null
  return active.closest('[data-block-id]')?.getAttribute('data-block-id') ?? null
}

function randomBlockKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4))
  const suffix = Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
  return `blk-${suffix}`
}

/**
 * Return the current block's `^block-key`, appending a fresh one when the
 * block has no key yet. The key stays in the Markdown body so links survive
 * a round-trip; the block id itself is not persisted.
 */
function ensureBlockKey(): string | null {
  if (!session) return null
  const blockId = currentBlockId()
  if (!blockId) return null

  const model = session.store.getModelById(blockId) as
    | { props?: { text?: BlockText } }
    | null
  const text = model?.props?.text
  if (!text) return null

  const current = text.toString()
  const existing = /\^([A-Za-z0-9-]+)\s*$/.exec(current)
  if (existing) return existing[1]

  const key = randomBlockKey()
  userEdited = true
  session.store.transact(() => {
    text.insert(` ^${key}`, text.length)
  })
  scheduleExport()
  return key
}

interface BlockItem {
  id: string
  el: HTMLElement
  text: string
  level: number
}

function blockItems(): BlockItem[] {
  if (!host.value) return []
  return Array.from(host.value.querySelectorAll<HTMLElement>('[data-block-id]'))
    .filter((el) => !el.querySelector('[data-block-id]'))
    .map((el) => {
      const id = el.getAttribute('data-block-id') ?? ''
      const model = session?.store.getModelById(id) as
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
  return host.value
}

function getOutlinePositions(): Array<{ level: number; text: string; top: number }> {
  const container = host.value
  if (!container) return []
  const base = container.getBoundingClientRect().top
  return blockItems()
    .filter((item) => item.level > 0)
    .map((item) => ({
      level: item.level,
      text: item.text,
      top: item.el.getBoundingClientRect().top - base + container.scrollTop,
    }))
}

function highlightBlock(el: HTMLElement) {
  el.classList.add('bs-anchor-highlight')
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  window.setTimeout(() => {
    el.classList.remove('bs-anchor-highlight')
  }, 2200)
}

async function scrollToAnchor(rawAnchor: string): Promise<boolean> {
  if (!session || !rawAnchor) return false
  const items = blockItems()
  if (!items.length) return false

  const anchor = rawAnchor.trim()
  const found = anchor.startsWith('^')
    ? items.find((item) => item.text.includes(anchor))
    : (() => {
        const target = anchor.replace(/^#+\s*/, '').trim()
        return (
          items.find((item) => item.text.trim() === target) ??
          items.find((item) => item.text.includes(target))
        )
      })()

  if (!found) return false
  highlightBlock(found.el)
  return true
}

async function scrollToLine(lineNumber: number): Promise<boolean> {
  if (!session || lineNumber <= 0) return false

  const lines = props.markdown.split(/\r?\n/)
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
      highlightBlock(found.el)
      return true
    }
  }

  const ordinal = lines
    .slice(0, Math.max(0, lineNumber - 1))
    .filter((line) => line.trim()).length
  const fallback = items[Math.min(ordinal, items.length - 1)]
  if (!fallback) return false
  highlightBlock(fallback.el)
  return true
}

function shouldRebuild(markdown: string): boolean {
  if (!session) return true
  if (props.path !== lastPath) return true
  if (resolvedTitle.value !== lastTitle) return true
  return markdown !== lastExported
}

function reload(markdown: string) {
  if (!mounted) return
  if (!shouldRebuild(markdown)) return
  void rebuild(markdown)
}

function retry() {
  void rebuild(props.markdown)
}

onMounted(() => {
  mounted = true
  void rebuild(props.markdown)
})

watch(
  () => [props.path, props.markdown, resolvedTitle.value] as const,
  ([, markdown]) => reload(markdown),
)

onBeforeUnmount(() => {
  mounted = false
  buildToken += 1
  destroySession()
})

defineExpose({
  status,
  error: errorMessage,
  reload: () => rebuild(props.markdown),
  exportMarkdown: exportCurrent,
  ensureBlockKey,
  currentBlockId,
  scrollToAnchor,
  scrollToLine,
  getScrollContainer,
  getOutlinePositions,
  focus: () => {
    editor?.querySelector<HTMLElement>('.affine-page-root')?.focus()
  },
})
</script>

<template>
  <div class="bs-editor">
    <div ref="host" class="bs-editor-host" />

    <div v-if="status !== 'ready'" class="bs-editor-state" role="status">
      <p v-if="status === 'loading'" class="bs-editor-state-text">正在加载编辑器…</p>
      <template v-else-if="status === 'error'">
        <p class="bs-editor-state-text bs-editor-state-error">
          {{ errorMessage || '编辑器初始化失败' }}
        </p>
        <button class="secondary" @click="retry">重试</button>
      </template>
      <p v-else class="bs-editor-state-text">准备中…</p>
    </div>
  </div>
</template>

<style scoped>
.bs-editor {
  position: relative;
  height: 100%;
  min-height: 0;
  background: var(--bg);
  color: var(--text);
}

.bs-editor-host {
  position: absolute;
  inset: 0;
  overflow: auto;
}

.bs-editor-host :deep(.affine-page-viewport),
.bs-editor-host :deep(editor-host) {
  display: block;
  min-height: 100%;
}

.bs-editor-host :deep(doc-title) {
  display: block;
}

.bs-editor-state {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 1rem;
  background: var(--bg);
  color: var(--text-muted);
  font-size: 0.875rem;
  text-align: center;
}

.bs-editor-state-text {
  margin: 0;
  max-width: 32rem;
}

.bs-editor-host :deep(.bs-anchor-highlight) {
  border-radius: 0.25rem;
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  outline: 2px solid color-mix(in srgb, var(--accent) 45%, transparent);
  outline-offset: 2px;
  transition: background 0.2s ease;
}

.bs-editor-state-error {
  color: var(--danger);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 0.75rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
