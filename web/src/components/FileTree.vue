<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import { useEventsStore } from '@/stores/events'
import { useTreeStore, type TreeNode } from '@/stores/tree'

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

onMounted(() => {
  if (!tree.loaded) void tree.load()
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
  dialogValue.value = joinPath(base, kind === 'folder' ? '新文件夹' : '未命名.md')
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
    window.alert('当前阶段只支持编辑 Markdown 文件。')
    return
  }
  navigate(node.path)
}

async function confirmCreate(value: string) {
  const current = dialog.value
  if (!current) return
  dialog.value = null

  let path = value.trim()
  if (!path) return
  if (current.kind === 'doc' && !path.endsWith('.md') && !path.endsWith('.markdown')) {
    path += '.md'
  }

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
    window.alert(error instanceof Error ? error.message : '创建失败')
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
    <p v-else-if="!tree.loading" class="placeholder">暂无文档。</p>

    <TextPromptDialog
      :open="!!dialog"
      :title="dialogTitle"
      label="相对 Vault 的路径"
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
</style>
