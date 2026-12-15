<script setup lang="ts">
import { ref } from 'vue'

import { api } from '@/api/client'
import { notice } from '@/composables/notice'
import { useGlossaryStore } from '@/stores/glossary'
import { composeGlossary } from '@/utils/glossaryGraph'

import GlossaryCanvas from './GlossaryCanvas.vue'
import GlossaryResultDialog from './GlossaryResultDialog.vue'
import GlossarySourcePanel from './GlossarySourcePanel.vue'

const store = useGlossaryStore()
const resultOpen = ref(false)
const resultCount = ref(0)
const sourceOpen = ref(true)

async function onDocDrop(path: string) {
  try {
    const data = await api.get<{ content: string }>(
      `/files/content?path=${encodeURIComponent(path)}`,
    )
    const { count, updated } = store.importMarkdown(path, data.content)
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

function generate() {
  const result = composeGlossary(store.nodes, store.edges)
  if (result.error) {
    notice.error(result.error)
    return
  }
  for (const warning of result.warnings) notice.info(warning)
  store.setResult(result.text)
  resultCount.value = result.count
  resultOpen.value = true
}
</script>

<template>
  <section class="glossary-view">
    <GlossaryCanvas @generate="generate" />

    <aside
      id="glossary-source-panel"
      class="source-drawer"
      :class="{ open: sourceOpen }"
    >
      <GlossarySourcePanel
        :files="store.files"
        @remove="store.removeFile"
        @doc-drop="onDocDrop"
      />
    </aside>

    <button
      type="button"
      class="drawer-toggle"
      :class="{ open: sourceOpen }"
      :aria-expanded="sourceOpen"
      aria-controls="glossary-source-panel"
      :aria-label="sourceOpen ? '收起术语库目录' : '展开术语库目录'"
      :title="sourceOpen ? '收起术语库目录' : '展开术语库目录'"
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

    <GlossaryResultDialog
      :open="resultOpen"
      :text="store.lastResult"
      :count="resultCount"
      @close="resultOpen = false"
    />
  </section>
</template>

<style scoped>
.glossary-view {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg);
}

.source-drawer {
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

.source-drawer.open {
  transform: translateX(0);
  box-shadow: 8px 0 28px rgb(0 0 0 / 10%);
}

.source-drawer :deep(.source-panel) {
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
