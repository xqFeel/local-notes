<script setup lang="ts">
import { ref } from 'vue'

import type { GlossaryFileView } from '@/stores/glossary'

import GlossaryFileCard from './GlossaryFileCard.vue'

defineProps<{ files: GlossaryFileView[] }>()
const emit = defineEmits<{
  remove: [path: string]
  'doc-drop': [path: string]
}>()

const dragging = ref(false)
let dragDepth = 0

function hasDocDrag(event: DragEvent): boolean {
  return (event.dataTransfer?.types ?? []).includes(
    'application/x-custom-notes-doc',
  )
}

function onDragEnter(event: DragEvent) {
  if (!hasDocDrag(event)) return
  dragDepth += 1
  dragging.value = true
}

function onDragOver(event: DragEvent) {
  if (!hasDocDrag(event)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}

function onDragLeave(event: DragEvent) {
  if (!hasDocDrag(event)) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragging.value = false
}

function onDrop(event: DragEvent) {
  if (!hasDocDrag(event)) return
  event.preventDefault()
  dragDepth = 0
  dragging.value = false
  const raw = event.dataTransfer?.getData('application/x-custom-notes-doc')
  if (!raw) return
  try {
    const data = JSON.parse(raw) as { path?: unknown }
    if (typeof data.path === 'string' && data.path) {
      emit('doc-drop', data.path)
    }
  } catch {
    // Ignore payloads that are not ours.
  }
}
</script>

<template>
  <aside
    class="source-panel"
    :class="{ dragging }"
    @dragenter="onDragEnter"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <header class="panel-head">
      <h2>术语库</h2>
      <span>从左侧目录拖入 Markdown</span>
    </header>

    <div v-if="!files.length" class="panel-empty">
      把左侧目录中的术语 Markdown 拖到这里，按 `##` 拆成术语卡片。
    </div>
    <div v-else class="file-list">
      <GlossaryFileCard
        v-for="file in files"
        :key="file.path"
        :file="file"
        @remove="emit('remove', file.path)"
      />
    </div>
  </aside>
</template>

<style scoped>
.source-panel {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 200px;
  min-height: 0;
  border-right: 1px solid var(--border);
  background: var(--surface);
}

.source-panel.dragging {
  background: color-mix(in srgb, var(--accent) 8%, var(--surface));
}

.panel-head {
  display: flex;
  flex: none;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.6rem 0.75rem 0.4rem;
}

.panel-head h2 {
  margin: 0;
  font-size: 0.8rem;
}

.panel-head span {
  color: var(--text-faint);
  font-size: 0.625rem;
}

.panel-empty {
  margin: 0.5rem 0.75rem;
  padding: 0.9rem 0.75rem;
  border: 1px dashed var(--border-strong);
  border-radius: 0.6rem;
  color: var(--text-faint);
  font-size: 0.7rem;
  line-height: 1.6;
  text-align: center;
}

.file-list {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.5rem;
  min-height: 0;
  padding: 0 0.6rem 0.6rem;
  overflow: auto;
}
</style>
