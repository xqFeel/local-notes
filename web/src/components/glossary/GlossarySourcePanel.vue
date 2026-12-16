<script setup lang="ts">
import { computed, ref } from 'vue'

import type { GlossaryFileView } from '@/stores/glossary'

import GlossaryFileCard from './GlossaryFileCard.vue'

const props = withDefaults(
  defineProps<{ files: GlossaryFileView[]; hint?: string }>(),
  { hint: '从左侧目录拖入 Markdown' },
)
const emit = defineEmits<{
  remove: [path: string]
  'doc-drop': [path: string]
}>()

const dragging = ref(false)
const collapsedDirs = ref<Set<string>>(new Set())
let dragDepth = 0

const directories = computed(() => {
  const groups = new Map<string, GlossaryFileView[]>()
  for (const file of props.files) {
    const slash = file.path.lastIndexOf('/')
    const dir = slash >= 0 ? file.path.slice(0, slash) : ''
    const list = groups.get(dir) ?? []
    list.push(file)
    groups.set(dir, list)
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([path, files]) => ({
      path,
      name: path ? (path.split('/').pop() ?? path) : '根目录',
      files: files.slice().sort((left, right) => left.name.localeCompare(right.name)),
    }))
})

function isDirOpen(path: string) {
  return !collapsedDirs.value.has(path)
}

function toggleDir(path: string) {
  const next = new Set(collapsedDirs.value)
  if (next.has(path)) next.delete(path)
  else next.add(path)
  collapsedDirs.value = next
}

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
      <span>{{ hint }}</span>
    </header>

    <div v-if="!files.length" class="panel-empty">
      把左侧目录中的术语 Markdown 拖到这里，按 `##` 拆成术语卡片。
    </div>
    <div v-else class="file-list">
      <div
        v-for="dir in directories"
        :key="dir.path"
        class="dir-group"
      >
        <button
          type="button"
          class="dir-head"
          :aria-expanded="isDirOpen(dir.path)"
          :title="`${dir.path || '根目录'} · ${dir.files.length} 个文件`"
          @click="toggleDir(dir.path)"
        >
          <svg
            class="chevron"
            :class="{ open: isDirOpen(dir.path) }"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="m5 6 3 3 3-3"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="dir-name">{{ dir.name }}</span>
          <span class="dir-count">{{ dir.files.length }}</span>
        </button>
        <div v-if="isDirOpen(dir.path)" class="dir-files">
          <GlossaryFileCard
            v-for="file in dir.files"
            :key="file.path"
            :file="file"
            @remove="emit('remove', file.path)"
          />
        </div>
      </div>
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
  gap: 0.4rem;
  min-height: 0;
  padding: 0 0.6rem 0.6rem;
  overflow: auto;
}

.dir-group {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.dir-head {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.3rem;
  padding: 0.3rem 0.35rem;
  border: none;
  border-radius: 0.35rem;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 0.7rem;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}

.dir-head:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.dir-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dir-count {
  flex: none;
  color: var(--text-faint);
  font-size: 0.6rem;
  font-weight: 400;
}

.dir-files {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding-left: 0.35rem;
}

.chevron {
  flex: none;
  width: 0.7rem;
  height: 0.7rem;
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
}

.chevron.open {
  transform: rotate(0deg);
}
</style>
