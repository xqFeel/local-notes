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
    <GlossarySourcePanel
      :files="store.files"
      @remove="store.removeFile"
      @doc-drop="onDocDrop"
    />
    <GlossaryCanvas @generate="generate" />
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
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg);
}
</style>
