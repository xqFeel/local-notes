<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import { notice } from '@/composables/notice'
import { useEventsStore } from '@/stores/events'
import { useTreeStore, type TreeNode } from '@/stores/tree'
import { normalizeEntryName } from '@/utils/names'

import TextPromptDialog from './TextPromptDialog.vue'
import TreeNodeItem from './TreeNodeItem.vue'

const tree = useTreeStore()
const events = useEventsStore()
const router = useRouter()
const route = useRoute()

const dialog = ref<{ kind: 'folder' | 'doc'; base: string } | null>(null)
const dialogValue = ref('')

let refreshTimer: number | undefined

const currentPath = computed(() => {
  const match = route.params.pathMatch
  return Array.isArray(match) ? match.join('/') : (match ?? '')
})

const dialogTitle = computed(() =>
  dialog.value?.kind === 'folder' ? '新建文件夹' : '新建文档',
)
const dialogLabel = computed(() =>
  dialog.value?.kind === 'folder' ? '文件夹名称' : '文档名称',
)

watch(
  () => events.version,
  () => {
    const type = events.lastEvent?.type
    if (type !== 'file.changed' && type !== 'graph.invalidated') return
    window.clearTimeout(refreshTimer)
    refreshTimer = window.setTimeout(() => {
      void tree.refresh()
    }, 250)
  },
)

function handleCreateEvent() {
  openCreate('doc')
}

onMounted(() => {
  if (!tree.loaded) void tree.load()
  window.addEventListener('custom-notes:create-doc', handleCreateEvent)
})

onBeforeUnmount(() => {
  window.removeEventListener('custom-notes:create-doc', handleCreateEvent)
})

function parentPath(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

function joinPath(base: string, name: string): string {
  return base ? `${base}/${name}` : name
}

function openCreate(kind: 'folder' | 'doc', node?: TreeNode) {
  const base = node
    ? node.type === 'dir'
      ? node.path
      : parentPath(node.path)
    : ''
  dialog.value = { kind, base }
  dialogValue.value = kind === 'folder' ? '新文件夹' : '未命名'
}

function openCreateFromNode(kind: 'folder' | 'doc', node: TreeNode) {
  openCreate(kind, node)
}

function navigate(path: string) {
  void router.push({ name: 'document', params: { pathMatch: path.split('/') } })
}

function onSelect(node: TreeNode) {
  if (node.type !== 'file') return
  if (node.is_markdown === false) {
    notice.error('当前阶段只支持编辑 Markdown 文件。')
    return
  }
  navigate(node.path)
}

async function confirmCreate(value: string) {
  const current = dialog.value
  if (!current) return
  const normalized = normalizeEntryName(value, current.kind)
  if (normalized.error) {
    notice.error(normalized.error)
    return
  }

  const path = joinPath(current.base, normalized.name)
  dialog.value = null

  try {
    if (current.kind === 'folder') {
      await api.post('/folders', { path })
      await tree.refresh()
      return
    }
    await api.post('/files', { path, content: '' })
    await tree.refresh()
    navigate(path)
  } catch (error) {
    notice.error(error instanceof Error ? error.message : '创建失败')
  }
}
</script>

<template>
  <div class="file-tree">
    <p v-if="tree.error" class="tree-error">{{ tree.error }}</p>

    <ul v-if="tree.nodes.length" class="tree-root">
      <TreeNodeItem
        v-for="node in tree.nodes"
        :key="node.path"
        :node="node"
        :selected="currentPath"
        @select="onSelect"
        @create-folder="openCreateFromNode('folder', $event)"
        @add-doc="openCreateFromNode('doc', $event)"
      />
    </ul>
    <div v-else-if="!tree.loading" class="tree-empty">
      <div class="tree-empty-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none">
          <rect x="6" y="5" width="20" height="24" rx="4" stroke="currentColor" stroke-width="1.6" />
          <path d="M11 12h10M11 17h10M11 22h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </div>
      <p class="tree-empty-title">还没有文档</p>
      <p class="tree-empty-hint">点击下方按钮，开始记录第一篇笔记。</p>
      <button type="button" class="tree-empty-action" @click="openCreate('doc')">
        新建文档
      </button>
    </div>

    <TextPromptDialog
      :open="!!dialog"
      :title="dialogTitle"
      :label="dialogLabel"
      :initial="dialogValue"
      confirm-text="创建"
      @confirm="confirmCreate"
      @cancel="dialog = null"
    />
  </div>
</template>

<style scoped>
.file-tree {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.tree-root {
  margin: 0;
  padding: 0;
  overflow: auto;
  min-height: 0;
}

.tree-error {
  margin: 0 0 0.5rem;
  color: var(--danger);
  font-size: 0.75rem;
}

.tree-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 2.25rem 1rem;
  color: var(--text-muted);
  text-align: center;
}

.tree-empty-mark {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  margin-bottom: 0.75rem;
  border: 1px dashed var(--border-strong);
  border-radius: 0.75rem;
  color: var(--accent);
  background: var(--bg);
}

.tree-empty-mark svg {
  width: 1.75rem;
  height: 1.75rem;
}

.tree-empty-title {
  margin: 0;
  color: var(--text);
  font-size: 0.875rem;
  font-weight: 600;
}

.tree-empty-hint {
  margin: 0.35rem 0 0.9rem;
  font-size: 0.75rem;
  line-height: 1.5;
}

.tree-empty-action {
  padding: 0.4rem 0.85rem;
  border: 1px solid var(--accent);
  border-radius: 0.45rem;
  background: var(--accent);
  color: var(--accent-text);
  font-size: 0.75rem;
}

.tree-empty-action:hover {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}
</style>
