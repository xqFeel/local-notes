<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'

import { api } from '@/api/client'
import GlossarySourcePanel from '@/components/glossary/GlossarySourcePanel.vue'
import { notice } from '@/composables/notice'
import { useActivityStore } from '@/stores/activity'
import { useGlossaryStore } from '@/stores/glossary'
import { useTreeStore } from '@/stores/tree'

import ActivityCanvas from './ActivityCanvas.vue'

interface TreeEntry {
  name: string
  path: string
  type: 'dir' | 'file'
  is_markdown?: boolean
  children?: TreeEntry[]
}

const props = defineProps<{ docPath?: string }>()

const activity = useActivityStore()
const glossary = useGlossaryStore()
const tree = useTreeStore()
const canvasRef = ref<{ fitAll: () => void } | null>(null)
const sourceOpen = ref(true)
let directoryToken = 0

function pageParts() {
  const docPath = props.docPath ?? ''
  const parts = docPath.split('/')
  if (parts.length < 3 || parts[0] !== '宇宙安全开发术语') return null
  return {
    pageDir: parts.slice(0, -1).join('/'),
    pageName: parts[parts.length - 2] as string,
  }
}

function collectPageFiles(
  nodes: TreeEntry[],
  pageDir: string,
  out: string[] = [],
) {
  for (const node of nodes) {
    const isMarkdown =
      node.type === 'file' && (node.is_markdown ?? /\.md$/i.test(node.name))
    if (isMarkdown && node.path.startsWith(`${pageDir}/`)) {
      const rest = node.path.slice(pageDir.length + 1)
      if (!rest.includes('/')) out.push(node.path)
    }
    if (node.children) collectPageFiles(node.children, pageDir, out)
  }
  return out.sort((left, right) => left.localeCompare(right))
}

async function loadDirectory() {
  const token = ++directoryToken
  const page = pageParts()
  glossary.clear()
  if (!page) return

  try {
    const data = await api.get<{ nodes: TreeEntry[] }>('/tree')
    if (token !== directoryToken) return
    const files = collectPageFiles(data.nodes, page.pageDir)
    for (const path of files) {
      const file = await api.get<{ content: string }>(
        `/files/content?path=${encodeURIComponent(path)}`,
      )
      if (token !== directoryToken) return
      glossary.importMarkdown(path, file.content)
    }
  } catch (error) {
    if (token === directoryToken) {
      notice.error(error instanceof Error ? error.message : '加载术语目录失败')
    }
  }
}

function loadFlow() {
  const page = pageParts()
  const pageName = page?.pageName ?? '页面'
  if (activity.pageName !== pageName) {
    activity.loadCommonFlow(pageName)
  }
  void nextTick().then(() => {
    window.setTimeout(() => canvasRef.value?.fitAll(), 250)
  })
}

function exportTarget() {
  const page = pageParts()
  if (page) {
    return `${page.pageDir}/导出/${page.pageName}-公共流程.md`
  }
  return '宇宙安全开发术语/导出/公共流程.md'
}

async function saveExport(markdown: string) {
  const path = exportTarget()
  try {
    let exists = false
    try {
      await api.get<{ hash: string }>(
        `/files/content?path=${encodeURIComponent(path)}`,
      )
      exists = true
    } catch {
      // Missing export file: create it below.
    }

    if (!exists) {
      try {
        await api.post('/files', { path, content: markdown })
      } catch {
        // A concurrent export may have created it; PUT still applies.
      }
    }
    await api.put('/files/content', { path, content: markdown })
    await tree.refresh()
    notice.success(`已导出到 ${path}`)
  } catch (error) {
    notice.error(error instanceof Error ? error.message : '导出失败')
  }
}

async function onDocDrop(path: string) {
  try {
    const data = await api.get<{ content: string }>(
      `/files/content?path=${encodeURIComponent(path)}`,
    )
    const { count, updated } = glossary.importMarkdown(path, data.content)
    if (!count) {
      notice.error('没有识别到术语，请检查 Markdown 格式。')
      return
    }
    notice.success(
      updated
        ? `已更新术语文件：${count} 个术语`
        : `已导入术语文件：${count} 个术语`,
    )
  } catch (error) {
    notice.error(error instanceof Error ? error.message : '读取术语文件失败')
  }
}

onMounted(() => {
  loadFlow()
  void loadDirectory()
})

watch(
  () => props.docPath,
  () => {
    loadFlow()
    void loadDirectory()
  },
)
</script>

<template>
  <section class="activity-view">
    <ActivityCanvas ref="canvasRef" @export="saveExport" />

    <aside
      id="activity-term-panel"
      class="term-drawer"
      :class="{ open: sourceOpen }"
    >
      <GlossarySourcePanel
        :files="glossary.files"
        hint="拖拽术语到右侧 frame"
        @remove="glossary.removeFile"
        @doc-drop="onDocDrop"
      />
    </aside>

    <button
      type="button"
      class="drawer-toggle"
      :class="{ open: sourceOpen }"
      :aria-expanded="sourceOpen"
      aria-controls="activity-term-panel"
      :aria-label="sourceOpen ? '收起术语目录' : '展开术语目录'"
      :title="sourceOpen ? '收起术语目录' : '展开术语目录'"
      @click="sourceOpen = !sourceOpen"
    >
      <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M10 3.5 5.5 8l4.5 4.5"
          stroke="currentColor"
          stroke-width="1.4"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
  </section>
</template>

<style scoped>
.activity-view {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg);
}

.term-drawer {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 20;
  display: flex;
  width: 200px;
  transform: translateX(-100%);
  transition:
    transform 0.22s ease,
    box-shadow 0.22s ease;
}

.term-drawer.open {
  transform: translateX(0);
  box-shadow: 8px 0 28px rgb(0 0 0 / 10%);
}

.term-drawer :deep(.source-panel) {
  height: 100%;
}

.drawer-toggle {
  position: absolute;
  top: 50%;
  left: 0;
  z-index: 30;
  display: flex;
  width: 15px;
  height: 56px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--border-strong);
  border-left: 0;
  border-radius: 0 8px 8px 0;
  background: var(--bg-elevated);
  box-shadow: 2px 0 10px rgb(0 0 0 / 8%);
  color: var(--text-muted);
  cursor: pointer;
  transform: translateY(-50%);
  transition:
    left 0.22s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}

.drawer-toggle.open {
  left: 200px;
}

.drawer-toggle:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.drawer-toggle svg {
  width: 0.8rem;
  height: 0.8rem;
  transition: transform 0.22s ease;
}

.drawer-toggle:not(.open) svg {
  transform: rotate(180deg);
}
</style>
