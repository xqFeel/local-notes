<script setup lang="ts">
import { computed, defineAsyncComponent, defineComponent, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import AttachmentDialog from '@/components/AttachmentDialog.vue'
import DashboardView from '@/views/DashboardView.vue'
import { confirmAction } from '@/composables/confirm'
import { notice as toast } from '@/composables/notice'
import DocumentOutline from '@/components/DocumentOutline.vue'
import DocumentTopbar, { type ViewMode } from '@/components/DocumentTopbar.vue'
import TextPromptDialog from '@/components/TextPromptDialog.vue'
import { setFrontmatterTitle, splitFrontmatter } from '@/editor/blocksuite/frontmatter'
import { extractOutline, type OutlineItem } from '@/editor/blocksuite/outline'
import { useEventsStore } from '@/stores/events'
import { useTreeStore } from '@/stores/tree'
import { normalizeEntryName } from '@/utils/names'

const EditorLoading = defineComponent({
  name: 'EditorLoading',
  render: () => h('div', { class: 'doc-editor-loading' }, '正在加载编辑器…'),
})
const BlockSuiteEditor = defineAsyncComponent({
  loader: () => import('@/components/BlockSuiteEditor.vue'),
  loadingComponent: EditorLoading,
  delay: 0,
})
const GraphCanvas = defineAsyncComponent(() => import('@/components/GraphCanvas.vue'))
const GlossaryView = defineAsyncComponent(
  () => import('@/components/glossary/GlossaryView.vue'),
)

interface FileContent {
  path: string
  content: string
  mtime_ns: number
  size: number
  hash: string
}

interface EditorHandle {
  scrollToLine?: (line: number, align?: 'center' | 'start') => void | Promise<boolean>
  exportMarkdown?: () => Promise<string>
  getScrollContainer?: () => HTMLElement | null
  getOutlinePositions?: () => Array<{ level: number; text: string; top: number }>
}

interface DocWarning {
  code: string
  message: string
  line: number
}

interface AttachmentItem {
  name: string
  path: string
  size: number
  referenced: boolean
}

const route = useRoute()
const router = useRouter()
const tree = useTreeStore()
const events = useEventsStore()

const path = computed(() => {
  const match = route.params.pathMatch
  return Array.isArray(match) ? match.join('/') : (match ?? '')
})

const title = computed(() => path.value.split('/').pop() ?? '')
const displayTitle = computed(
  () => splitFrontmatter(content.value).title || title.value.replace(/\.(md|markdown)$/i, ''),
)
const lineParam = computed(() => {
  const raw = route.query.line
  const value = Array.isArray(raw) ? raw[0] : raw
  if (!value) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null
})

const content = ref('')
const savedContent = ref('')
const baseHash = ref('')
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')
const warnings = ref<DocWarning[]>([])
const attachments = ref<AttachmentItem[]>([])
const assetsPath = ref('')
const attachmentsOpen = ref(false)
const externalChange = ref(false)
const conflict = ref(false)
const autosave = ref(false)
const hasSaved = ref(false)
const editing = ref(false)
const view = ref<ViewMode>('document')
const pendingLine = ref<number | null>(null)
const prompt = ref<'title' | 'rename' | null>(null)
const editorRef = ref<EditorHandle | null>(null)
const outline = computed<OutlineItem[]>(() =>
  extractOutline(content.value).filter((item) => item.level <= 3),
)
const activeOutlineId = ref('')

let ignoreSelfSaveUntil = 0
let saveTimer: number | undefined
let noticeTimer: number | undefined
let metaTimer: number | undefined
let outlineFrame = 0
let outlineContainer: HTMLElement | null = null
let lastOutlineSync = 0

const dirty = computed(() => editing.value || content.value !== savedContent.value)

async function loadDoc() {
  if (!path.value) {
    content.value = ''
    savedContent.value = ''
    baseHash.value = ''
    error.value = ''
    hasSaved.value = false
    editing.value = false
    pendingLine.value = null
    return
  }

  pendingLine.value = lineParam.value
  loading.value = true
  error.value = ''
  externalChange.value = false
  conflict.value = false
  editing.value = false
  window.clearTimeout(saveTimer)
  try {
    const data = await api.get<FileContent>(
      `/files/content?path=${encodeURIComponent(path.value)}`,
    )
    content.value = data.content
    savedContent.value = data.content
    baseHash.value = data.hash
    hasSaved.value = false
    void loadDocumentMeta()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '读取文件失败'
    content.value = ''
    savedContent.value = ''
    baseHash.value = ''
    hasSaved.value = false
  } finally {
    loading.value = false
  }

  if (!error.value) {
    await nextTick()
    if (lineParam.value) {
      void jumpToLine(lineParam.value)
    }
  }
}

watch(path, loadDoc, { immediate: true })
watch(
  () => route.query.line,
  () => {
    if (loading.value || !lineParam.value) return
    void jumpToLine(lineParam.value)
  },
)
watch(
  () => events.version,
  () => {
    const event = events.lastEvent
    if (!event || event.type !== 'file.changed' || event.path !== path.value) return
    // Ignore the watcher echo from our own save; otherwise the editor remounts
    // and loses focus/selection right after saving.
    if (Date.now() < ignoreSelfSaveUntil) return
    if (conflict.value) return

    if (event.change === 'deleted') {
      void router.push('/doc')
      return
    }
    if (dirty.value) {
      externalChange.value = true
    } else {
      void loadDoc()
    }
  },
)

async function loadDocumentMeta() {
  if (!path.value) {
    warnings.value = []
    attachments.value = []
    assetsPath.value = ''
    return
  }
  try {
    const data = await api.get<{ warnings?: DocWarning[] }>(
      `/docs/by-path?path=${encodeURIComponent(path.value)}`,
    )
    warnings.value = data.warnings ?? []
  } catch {
    warnings.value = []
  }
  try {
    const data = await api.get<{
      assets_path: string
      items: AttachmentItem[]
    }>(`/docs/attachments?path=${encodeURIComponent(path.value)}`)
    attachments.value = data.items
    assetsPath.value = data.assets_path
  } catch {
    attachments.value = []
    assetsPath.value = ''
  }
}

function scheduleMetaRefresh() {
  window.clearTimeout(metaTimer)
  metaTimer = window.setTimeout(() => {
    void loadDocumentMeta()
  }, 600)
}

async function revealAttachment(target: string) {
  const name = target.split('/').pop() ?? target
  const confirmed = await confirmAction({
    title: '打开所在位置',
    message: `打开 ${name} 所在位置？`,
    confirmText: '打开',
  })
  if (!confirmed) return
  try {
    await api.post('/assets/reveal', { path: target })
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '打开位置失败')
  }
}

async function jumpToLine(lineNumber: number) {
  pendingLine.value = lineNumber
  if (view.value !== 'document') return
  await nextTick()
  for (let index = 0; index < 20; index += 1) {
    const fn = editorRef.value?.scrollToLine
    if (typeof fn === 'function' && (await fn(lineNumber))) {
      pendingLine.value = null
      return
    }
    await new Promise((resolve) => window.setTimeout(resolve, 120))
  }
  error.value = `未定位到第 ${lineNumber} 行对应的块`
}

function showNotice(message: string) {
  notice.value = message
  window.clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => {
    notice.value = ''
  }, 3000)
}

function scheduleAutosave() {
  window.clearTimeout(saveTimer)
  if (!autosave.value || conflict.value || !path.value) return
  saveTimer = window.setTimeout(() => {
    void save()
  }, 700)
}

function onBlockSuiteUpdate(markdown: string) {
  content.value = markdown
  scheduleAutosave()
  scheduleMetaRefresh()
}

async function save(force = false) {
  if (!path.value || saving.value) return
  if (!force && !dirty.value) return

  saving.value = true
  error.value = ''
  try {
    const payload: Record<string, string> = {
      path: path.value,
      content: content.value,
    }
    if (!force && baseHash.value) {
      payload.base_hash = baseHash.value
    }
    const data = await api.put<FileContent>('/files/content', payload)
    savedContent.value = content.value
    baseHash.value = data.hash
    externalChange.value = false
    conflict.value = false
    hasSaved.value = true
    editing.value = false
    ignoreSelfSaveUntil = Date.now() + 1500
    window.setTimeout(() => {
      void loadDocumentMeta()
    }, 600)
  } catch (err) {
    const message = err instanceof Error ? err.message : '保存失败'
    if (!force && message.includes('changed on disk')) {
      conflict.value = true
      externalChange.value = false
      error.value = '磁盘内容已被外部修改，自动保存已暂停。'
    } else {
      error.value = message
    }
  } finally {
    saving.value = false
  }
}

function reloadFromConflict() {
  conflict.value = false
  void loadDoc()
}

function onKeydown(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    void save()
  }
}

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value) return
  event.preventDefault()
  event.returnValue = ''
}

function goTo(pathValue: string) {
  void router.push({ name: 'document', params: { pathMatch: pathValue.split('/') } })
}

const promptTitle = computed(() =>
  prompt.value === 'title' ? '修改标题' : '修改文件名',
)
const promptInitial = computed(() =>
  prompt.value === 'title'
    ? displayTitle.value
    : (path.value.split('/').pop() ?? ''),
)
const promptLabel = computed(() => (prompt.value === 'title' ? '标题' : '文件名'))

function openTitlePrompt() {
  if (!path.value) return
  prompt.value = 'title'
}

function openRenamePrompt() {
  if (!path.value) return
  prompt.value = 'rename'
}

function parentPath(pathValue: string): string {
  const index = pathValue.lastIndexOf('/')
  return index >= 0 ? pathValue.slice(0, index) : ''
}

async function confirmPrompt(value: string) {
  const mode = prompt.value
  if (!mode || !path.value) return

  if (mode === 'title') {
    prompt.value = null
    const next = value.trim()
    if (!next || next === displayTitle.value) return
    content.value = setFrontmatterTitle(content.value, next)
    if (!conflict.value) await save()
    return
  }

  const normalized = normalizeEntryName(value, 'doc')
  if (normalized.error) {
    toast.error(normalized.error)
    return
  }
  const target = parentPath(path.value)
    ? `${parentPath(path.value)}/${normalized.name}`
    : normalized.name
  if (target === path.value) {
    prompt.value = null
    return
  }
  prompt.value = null

  try {
    await api.post('/files/rename', { from: path.value, to: target })
    await tree.refresh()
    goTo(target)
  } catch (err) {
    error.value = err instanceof Error ? err.message : '重命名失败'
  }
}

async function deleteCurrent() {
  if (!path.value) return
  const confirmed = await confirmAction({
    title: '删除文档',
    message: `删除 ${path.value.split('/').pop() ?? path.value}？此操作不可撤销。`,
    confirmText: '删除',
    danger: true,
  })
  if (!confirmed) return

  try {
    await api.del(`/files?path=${encodeURIComponent(path.value)}`)
    await tree.refresh()
    void router.push('/doc')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除失败'
  }
}

async function changeView(next: ViewMode) {
  view.value = next
  if (next === 'document') {
    await nextTick()
    setupOutlineTracking()
    const line = pendingLine.value
    if (line) {
      pendingLine.value = null
      void jumpToLine(line)
    }
  } else {
    stopOutlineTracking()
  }
}

async function downloadCurrent() {
  let markdown = content.value
  if (view.value === 'document' && typeof editorRef.value?.exportMarkdown === 'function') {
    markdown = await editorRef.value.exportMarkdown()
    content.value = markdown
  }
  const name = (displayTitle.value || 'note')
    .replace(/[\\/:*?"<>|]/g, '-')
    .trim()
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${name || 'note'}.md`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
  showNotice('已下载 Markdown')
}

function stopOutlineTracking() {
  if (outlineFrame) {
    window.cancelAnimationFrame(outlineFrame)
    outlineFrame = 0
  }
  outlineContainer?.removeEventListener('scroll', onOutlineScroll)
  outlineContainer = null
}

function onOutlineScroll() {
  if (outlineFrame) return
  outlineFrame = window.requestAnimationFrame(() => {
    outlineFrame = 0
    // Reading every heading's position is layout work; ~12 updates per second
    // is enough to keep the active tick in sync without doing it every frame.
    const now = performance.now()
    if (now - lastOutlineSync < 80) return
    lastOutlineSync = now
    syncOutline()
  })
}

function syncOutline() {
  if (!outline.value.length) {
    activeOutlineId.value = ''
    return
  }
  const positions = editorRef.value?.getOutlinePositions?.() ?? []
  if (!positions.length) {
    activeOutlineId.value = outline.value[0]?.id ?? ''
    return
  }
  const threshold = (outlineContainer?.scrollTop ?? 0) + 96
  let index = 0
  positions.forEach((position, positionIndex) => {
    if (position.top <= threshold) index = positionIndex
  })
  activeOutlineId.value = outline.value[index]?.id ?? outline.value[0]?.id ?? ''
}

function setupOutlineTracking() {
  stopOutlineTracking()
  if (view.value !== 'document') return
  void nextTick(() => {
    const container = editorRef.value?.getScrollContainer?.()
    if (!container) return
    outlineContainer = container
    container.addEventListener('scroll', onOutlineScroll, { passive: true })
    syncOutline()
  })
}

function onEditorReady() {
  setupOutlineTracking()
}

async function selectOutline(item: OutlineItem) {
  activeOutlineId.value = item.id
  await editorRef.value?.scrollToLine?.(item.line, 'start')
}

watch(outline, (items) => {
  if (!items.length) {
    activeOutlineId.value = ''
    return
  }
  if (!items.some((item) => item.id === activeOutlineId.value)) {
    activeOutlineId.value = items[0]?.id ?? ''
  }
})

watch(view, (next) => {
  if (next === 'document') void nextTick(setupOutlineTracking)
  else stopOutlineTracking()
})

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('beforeunload', onBeforeUnload)

  void import('@/editor/blocksuite/document').then((module) => {
    ;(window as Window & { __bsRoundTrip?: typeof module.roundTripMarkdown }).__bsRoundTrip =
      module.roundTripMarkdown
  })
})

onBeforeUnmount(() => {
  window.clearTimeout(saveTimer)
  window.clearTimeout(noticeTimer)
  window.clearTimeout(metaTimer)
  stopOutlineTracking()
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('beforeunload', onBeforeUnload)
})
</script>

<template>
  <section class="doc-view">
    <template v-if="path">
      <DocumentTopbar
        :view="view"
        :title="displayTitle"
        :dirty="dirty"
        :saving="saving"
        :conflict="conflict"
        :has-saved="hasSaved"
        :can-download="!!path"
        :has-attachments="attachments.some((item) => item.referenced)"
        @change-view="changeView"
        @edit-title="openTitlePrompt"
        @download="downloadCurrent"
        @rename="openRenamePrompt"
        @attachments="attachmentsOpen = true"
        @delete="deleteCurrent"
      />

      <template v-if="view !== 'glossary'">
        <p v-if="error" class="doc-error">{{ error }}</p>
        <p v-if="notice" class="doc-notice success">{{ notice }}</p>
        <p v-if="warnings.length" class="doc-notice">
          <span v-for="warning in warnings" :key="`${warning.code}:${warning.line}`">
            {{ warning.message }}
            <button class="link-button" @click="jumpToLine(warning.line)">
              第 {{ warning.line }} 行
            </button>
          </span>
        </p>
        <p v-if="externalChange" class="doc-notice">
          磁盘内容已更新，当前有未保存修改。
          <button class="link-button" @click="loadDoc">重新加载</button>
          <button class="link-button" @click="externalChange = false">保留修改</button>
        </p>
        <p v-if="conflict" class="doc-notice">
          磁盘内容已被外部修改，自动保存已暂停。
          <button class="link-button" @click="save(true)">用当前内容覆盖磁盘</button>
          <button class="link-button" @click="reloadFromConflict">重新加载磁盘内容</button>
        </p>
      </template>

      <div v-if="loading" class="doc-empty">加载中…</div>
      <div v-else class="doc-body">
        <div v-if="view === 'document'" class="doc-main">
          <BlockSuiteEditor
            ref="editorRef"
            :key="path"
            :markdown="content"
            :path="path"
            :title="displayTitle"
            :autofocus="true"
            @ready="onEditorReady"
            @edit="editing = true"
            @update:markdown="onBlockSuiteUpdate"
          />
        </div>
        <textarea
          v-else-if="view === 'source'"
          v-model="content"
          class="doc-main doc-source-view"
          spellcheck="false"
        />
        <div v-else-if="view === 'graph'" class="doc-main doc-graph-main">
          <GraphCanvas scope="local" :path="path" :depth="0" />
        </div>
        <div v-else class="doc-main doc-glossary-main">
          <GlossaryView />
        </div>

        <DocumentOutline
          v-if="view === 'document'"
          :items="outline"
          :active-id="activeOutlineId"
          @select="selectOutline"
        />
      </div>
    </template>

    <DashboardView v-else />

    <AttachmentDialog
      :open="attachmentsOpen"
      :items="attachments"
      :assets-path="assetsPath"
      @close="attachmentsOpen = false"
      @reveal="revealAttachment"
    />

    <TextPromptDialog
      :open="!!prompt"
      :title="promptTitle"
      :label="promptLabel"
      :initial="promptInitial"
      :confirm-text="prompt === 'title' ? '保存' : '重命名'"
      @confirm="confirmPrompt"
      @cancel="prompt = null"
    />
  </section>
</template>

<style scoped>
.doc-view {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--bg);
}

.doc-body {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.doc-main {
  display: flex;
  flex: 1;
  width: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.doc-main > * {
  flex: 1;
  min-width: 0;
}

.doc-error {
  margin: 0;
  padding: 0.5rem 1rem;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  color: var(--danger);
  font-size: 0.75rem;
}

.doc-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  padding: 0.5rem 1rem;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  color: var(--warning);
  font-size: 0.75rem;
}

.doc-notice.success {
  color: var(--success);
}

.link-button {
  padding: 0;
  border: none;
  background: none;
  color: var(--link);
  text-decoration: underline;
  font-size: inherit;
}

.doc-source-view {
  width: 100%;
  height: 100%;
  flex: 1;
  margin: 0;
  padding: 1rem;
  overflow: auto;
  border: 0;
  outline: none;
  resize: none;
  box-sizing: border-box;
  color: var(--code-text);
  background: var(--code-bg);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 0.8125rem;
  line-height: 1.6;
  tab-size: 2;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.doc-empty {
  flex: 1;
  padding: clamp(1rem, 2.5vw, 1.5rem);
  overflow: auto;
}

.doc-editor-loading {
  display: flex;
  height: 100%;
  min-height: 12rem;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 0.875rem;
}

</style>
