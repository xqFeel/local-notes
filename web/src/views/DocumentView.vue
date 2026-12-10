<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import DocumentOutline from '@/components/DocumentOutline.vue'
import DocumentTopbar, { type ViewMode } from '@/components/DocumentTopbar.vue'
import TextPromptDialog from '@/components/TextPromptDialog.vue'
import type { WikiLinkParts } from '@/editor/blocksuite/document'
import { setFrontmatterTitle, splitFrontmatter } from '@/editor/blocksuite/frontmatter'
import { extractOutline, type OutlineItem } from '@/editor/blocksuite/outline'
import { useEventsStore } from '@/stores/events'
import { useTreeStore } from '@/stores/tree'

const BlockSuiteEditor = defineAsyncComponent(() => import('@/components/BlockSuiteEditor.vue'))
const GraphCanvas = defineAsyncComponent(() => import('@/components/GraphCanvas.vue'))

interface FileContent {
  path: string
  content: string
  mtime_ns: number
  size: number
  hash: string
}

interface EditorHandle {
  scrollToLine?: (line: number) => void | Promise<boolean>
  ensureBlockKey?: () => string | null
  scrollToAnchor?: (anchor: string) => Promise<boolean>
  exportMarkdown?: () => Promise<string>
  getScrollContainer?: () => HTMLElement | null
  getOutlinePositions?: () => Array<{ level: number; text: string; top: number }>
}

interface DocWarning {
  code: string
  message: string
  line: number
  block_key?: string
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
const anchor = computed(() => {
  const raw = route.hash.startsWith('#') ? route.hash.slice(1) : route.hash
  if (!raw) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
})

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
const externalChange = ref(false)
const conflict = ref(false)
const autosave = ref(false)
const hasSaved = ref(false)
const view = ref<ViewMode>('document')
const prompt = ref<'title' | 'rename' | null>(null)
const editorRef = ref<EditorHandle | null>(null)
const outline = computed<OutlineItem[]>(() => extractOutline(content.value))
const activeOutlineId = ref('')

let ignoreSelfSaveUntil = 0
let saveTimer: number | undefined
let noticeTimer: number | undefined
let outlineFrame = 0
let outlineContainer: HTMLElement | null = null

const dirty = computed(() => content.value !== savedContent.value)

async function loadDoc() {
  if (!path.value) {
    content.value = ''
    savedContent.value = ''
    baseHash.value = ''
    error.value = ''
    hasSaved.value = false
    return
  }

  loading.value = true
  error.value = ''
  externalChange.value = false
  conflict.value = false
  view.value = 'document'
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
    if (anchor.value) {
      void jumpToAnchor()
    } else if (lineParam.value) {
      void jumpToLine(lineParam.value)
    }
  }
}

watch(path, loadDoc, { immediate: true })
watch(
  () => route.query.line,
  () => {
    if (loading.value || anchor.value || !lineParam.value) return
    void jumpToLine(lineParam.value)
  },
)
watch(
  () => route.hash,
  () => {
    if (!anchor.value && lineParam.value) {
      void jumpToLine(lineParam.value)
      return
    }
    void jumpToAnchor()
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
}

async function scrollBlockSuite(
  method: 'scrollToAnchor' | 'scrollToLine',
  value: string | number,
  attempts = 20,
) {
  for (let index = 0; index < attempts; index += 1) {
    const fn = editorRef.value?.[method]
    if (typeof fn === 'function') {
      const ok = await (method === 'scrollToAnchor'
        ? (fn as (anchor: string) => Promise<boolean>)(value as string)
        : (fn as (line: number) => Promise<boolean>)(value as number))
      if (ok) return true
    }
    await new Promise((resolve) => window.setTimeout(resolve, 120))
  }
  return false
}

async function jumpToLine(lineNumber: number) {
  view.value = 'document'
  await nextTick()
  const found = await scrollBlockSuite('scrollToLine', lineNumber)
  if (!found) error.value = `未定位到第 ${lineNumber} 行对应的块`
}

async function jumpToAnchor() {
  const target = anchor.value
  if (!target || !path.value || loading.value) return

  view.value = 'document'
  await nextTick()
  const found = await scrollBlockSuite('scrollToAnchor', target)
  if (!found) error.value = `未找到锚点：${target}`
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

async function onOpenWikiLink(link: WikiLinkParts) {
  if (!path.value) return

  if (!link.target) {
    await router.push({
      name: 'document',
      params: { pathMatch: path.value.split('/') },
      hash: link.anchor ? `#${link.anchor}` : '',
    })
    return
  }

  try {
    const resolved = await api.get<{ resolved: boolean; path: string | null }>(
      `/docs/resolve-link?source=${encodeURIComponent(path.value)}` +
        `&target=${encodeURIComponent(link.target)}`,
    )
    if (!resolved.resolved || !resolved.path) {
      error.value = `未找到目标文档：${link.target}`
      return
    }
    await router.push({
      name: 'document',
      params: { pathMatch: resolved.path.split('/') },
      hash: link.anchor ? `#${link.anchor}` : '',
    })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '链接解析失败'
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
  prompt.value === 'title' ? displayTitle.value : path.value,
)

function openTitlePrompt() {
  if (!path.value) return
  prompt.value = 'title'
}

function openRenamePrompt() {
  if (!path.value) return
  prompt.value = 'rename'
}

async function confirmPrompt(value: string) {
  const mode = prompt.value
  prompt.value = null
  if (!mode || !path.value) return

  if (mode === 'title') {
    const next = value.trim()
    if (!next || next === displayTitle.value) return
    content.value = setFrontmatterTitle(content.value, next)
    if (!conflict.value) await save()
    return
  }

  let target = value.trim()
  if (!target || target === path.value) return
  if (!target.endsWith('.md') && !target.endsWith('.markdown')) {
    target += '.md'
  }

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
  if (!window.confirm(`删除 ${path.value}？此操作不可撤销。`)) return

  try {
    await api.del(`/files?path=${encodeURIComponent(path.value)}`)
    await tree.refresh()
    void router.push('/doc')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '删除失败'
  }
}

function changeView(next: ViewMode) {
  view.value = next
  if (next === 'document') {
    void nextTick(setupOutlineTracking)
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
  await editorRef.value?.scrollToLine?.(item.line)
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
        @change-view="changeView"
        @edit-title="openTitlePrompt"
        @download="downloadCurrent"
        @rename="openRenamePrompt"
        @delete="deleteCurrent"
      />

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
            @update:markdown="onBlockSuiteUpdate"
            @open-wiki-link="onOpenWikiLink"
          />
        </div>
        <pre v-else-if="view === 'source'" class="doc-main doc-source-view">{{ content }}</pre>
        <div v-else class="doc-main doc-graph-main">
          <GraphCanvas scope="local" :path="path" :depth="1" />
        </div>

        <DocumentOutline
          v-if="view === 'document'"
          :items="outline"
          :active-id="activeOutlineId"
          @select="selectOutline"
        />
      </div>
    </template>

    <div v-else class="doc-empty">
      <h1>文档</h1>
      <p class="placeholder">从左侧选择一篇笔记，或新建笔记。</p>
    </div>

    <TextPromptDialog
      :open="!!prompt"
      :title="promptTitle"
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
  height: 100%;
  margin: 0;
  padding: 1rem;
  overflow: auto;
  color: var(--code-text);
  background: var(--code-bg);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 0.8125rem;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.doc-empty {
  flex: 1;
  padding: clamp(1rem, 2.5vw, 1.5rem);
  overflow: auto;
}

</style>
