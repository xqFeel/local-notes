<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import SidebarPanel from '@/components/SidebarPanel.vue'
import type { WikiLinkParts } from '@/editor/blocksuite/document'
import { splitFrontmatter } from '@/editor/blocksuite/frontmatter'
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
const showGraph = ref(true)
const externalChange = ref(false)
const conflict = ref(false)
const autosave = ref(false)
const mode = ref<'edit' | 'source'>('edit')
const currentBlockKey = ref<string | null>(null)
const editorRef = ref<EditorHandle | null>(null)

let ignoreSelfSaveUntil = 0
let saveTimer: number | undefined
let noticeTimer: number | undefined

const dirty = computed(() => content.value !== savedContent.value)
const saveStatus = computed(() => {
  if (saving.value) return '保存中…'
  if (conflict.value) return '冲突：未写入'
  if (dirty.value) return '未保存'
  return '已保存'
})

async function loadDoc() {
  if (!path.value) {
    content.value = ''
    savedContent.value = ''
    baseHash.value = ''
    error.value = ''
    return
  }

  loading.value = true
  error.value = ''
  externalChange.value = false
  conflict.value = false
  mode.value = 'edit'
  window.clearTimeout(saveTimer)
  try {
    const data = await api.get<FileContent>(
      `/files/content?path=${encodeURIComponent(path.value)}`,
    )
    content.value = data.content
    savedContent.value = data.content
    baseHash.value = data.hash
    void loadDocumentMeta()
  } catch (err) {
    error.value = err instanceof Error ? err.message : '读取文件失败'
    content.value = ''
    savedContent.value = ''
    baseHash.value = ''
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
watch(path, () => {
  currentBlockKey.value = null
})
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
  mode.value = 'edit'
  await nextTick()
  const found = await scrollBlockSuite('scrollToLine', lineNumber)
  if (!found) error.value = `未定位到第 ${lineNumber} 行对应的块`
}

async function jumpToAnchor() {
  const target = anchor.value
  if (!target || !path.value || loading.value) return

  mode.value = 'edit'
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
    ignoreSelfSaveUntil = Date.now() + 1500
    showNotice('已保存')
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

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    const textarea = document.createElement('textarea')
    textarea.value = value
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const copied = document.execCommand('copy')
    textarea.remove()
    return copied
  }
}

async function copyBlockLink() {
  if (!path.value) return

  if (mode.value !== 'edit') mode.value = 'edit'
  await nextTick()

  let key: string | null = null
  for (let index = 0; index < 12; index += 1) {
    if (typeof editorRef.value?.ensureBlockKey === 'function') {
      key = editorRef.value.ensureBlockKey()
      break
    }
    await new Promise((resolve) => window.setTimeout(resolve, 100))
  }

  if (!key) {
    error.value = '请将光标放在有文字的正文块上，再生成块链接'
    return
  }

  if (typeof editorRef.value?.exportMarkdown === 'function') {
    const markdown = await editorRef.value.exportMarkdown()
    content.value = markdown
  }
  if (dirty.value && !conflict.value) {
    await save()
  }

  const link = `[[${path.value}#^${key}]]`
  const copied = await copyText(link)
  showNotice(copied ? `已复制块链接：${link}` : `块链接：${link}`)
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

async function renameCurrent() {
  if (!path.value) return

  const input = window.prompt('重命名或移动（相对 Vault）', path.value)
  if (!input) return

  let target = input.trim()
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
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('beforeunload', onBeforeUnload)
})
</script>

<template>
  <section class="page">
    <aside class="sidebar">
      <SidebarPanel :path="path" :block-key="currentBlockKey ?? undefined" />
    </aside>

    <div class="doc-content">
      <template v-if="path">
        <div class="doc-toolbar">
          <div class="doc-title" :title="path">
            <span>{{ title }}</span>
            <span v-if="dirty" class="dirty-dot" title="未保存" />
          </div>
          <span class="doc-status" :class="{ 'doc-status-warn': dirty || conflict }">
            {{ saveStatus }}
          </span>
          <button :disabled="!dirty || saving || conflict" @click="save()">保存</button>
          <label class="doc-toggle">
            <input v-model="autosave" type="checkbox">
            自动保存
          </label>
          <button class="secondary" :disabled="saving" @click="copyBlockLink">块链接</button>
          <button class="secondary" @click="mode = mode === 'edit' ? 'source' : 'edit'">
            {{ mode === 'edit' ? '源码' : '编辑' }}
          </button>
          <button class="secondary" @click="showGraph = !showGraph">
            {{ showGraph ? '隐藏图谱' : '显示图谱' }}
          </button>
          <button class="secondary" @click="renameCurrent">重命名</button>
          <button class="danger" @click="deleteCurrent">删除</button>
        </div>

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
        <div v-else class="doc-editor">
          <pre v-if="mode === 'source'" class="doc-source-view">{{ content }}</pre>
          <BlockSuiteEditor
            v-else
            ref="editorRef"
            :key="path"
            :markdown="content"
            :path="path"
            :title="displayTitle"
            :autofocus="true"
            @update:markdown="onBlockSuiteUpdate"
            @block-key-change="currentBlockKey = $event"
            @open-wiki-link="onOpenWikiLink"
          />
        </div>
      </template>

      <div v-else class="doc-empty">
        <h1>文档</h1>
        <p class="placeholder">从左侧选择一篇笔记，或新建笔记。</p>
      </div>
    </div>

    <aside v-if="showGraph && path" class="doc-graph">
      <GraphCanvas scope="local" :path="path" :depth="1" />
    </aside>
  </section>
</template>

<style scoped>
.doc-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.doc-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 1rem;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  flex: none;
}

.doc-title {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  margin-right: auto;
  min-width: 0;
  overflow: hidden;
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.dirty-dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--warning);
  flex: none;
}

.doc-status {
  color: var(--text-muted);
  font-size: 0.75rem;
  white-space: nowrap;
}

.doc-status-warn {
  color: var(--warning);
}

.doc-toggle {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  color: var(--text-muted);
  font-size: 0.75rem;
  white-space: nowrap;
}

.doc-toolbar button {
  font-size: 0.75rem;
}

.doc-toolbar .secondary {
  color: var(--text-muted);
}

.doc-toolbar .danger {
  color: var(--danger);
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

.doc-editor {
  flex: 1;
  min-height: 0;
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

.doc-graph {
  flex: 0 1 clamp(16rem, 32vw, 30rem);
  min-width: 14rem;
  min-height: 0;
  border-left: 1px solid var(--border);
  background: var(--bg);
}

@media (max-width: 1100px) {
  .doc-graph {
    flex-basis: 38%;
  }
}

@media (max-width: 720px) {
  .doc-graph {
    flex: 0 0 auto;
    min-width: 0;
    max-height: 40vh;
    border-left: none;
    border-top: 1px solid var(--border);
  }
}

.doc-empty {
  flex: 1;
  padding: clamp(1rem, 2.5vw, 1.5rem);
  overflow: auto;
}
</style>
