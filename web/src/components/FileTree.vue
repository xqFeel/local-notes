<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import { useEventsStore } from '@/stores/events'
import { useTreeStore, type TreeNode } from '@/stores/tree'

import TreeNodeItem from './TreeNodeItem.vue'

const tree = useTreeStore()
const events = useEventsStore()
const router = useRouter()
const route = useRoute()

let refreshTimer: number | undefined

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

const currentPath = computed(() => {
  const match = route.params.pathMatch
  return Array.isArray(match) ? match.join('/') : (match ?? '')
})

const baseDir = computed(() => {
  const index = currentPath.value.lastIndexOf('/')
  return index >= 0 ? currentPath.value.slice(0, index + 1) : ''
})

onMounted(() => {
  if (!tree.loaded) void tree.load()
})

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

async function createNote() {
  const input = window.prompt('新建笔记（相对 Vault 的路径）', `${baseDir.value}未命名.md`)
  if (!input) return

  let path = input.trim()
  if (!path) return
  if (!path.endsWith('.md') && !path.endsWith('.markdown')) path += '.md'

  try {
    await api.post('/files', { path, content: '' })
    await tree.refresh()
    navigate(path)
  } catch (error) {
    window.alert(error instanceof Error ? error.message : '新建失败')
  }
}
</script>

<template>
  <div class="file-tree">
    <div class="tree-toolbar">
      <button @click="createNote">新建笔记</button>
      <button class="secondary" @click="tree.refresh">刷新</button>
    </div>

    <p v-if="tree.error" class="tree-error">{{ tree.error }}</p>

    <ul v-if="tree.nodes.length" class="tree-root">
      <TreeNodeItem
        v-for="node in tree.nodes"
        :key="node.path"
        :node="node"
        :selected="currentPath"
        @select="onSelect"
      />
    </ul>
    <p v-else-if="!tree.loading" class="placeholder">Vault 为空，点击“新建笔记”。</p>
  </div>
</template>

<style scoped>
.file-tree {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.tree-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  margin-bottom: 0.625rem;
}

.tree-toolbar button {
  flex: 1;
  font-size: 0.75rem;
  padding: 0.25rem 0.375rem;
}

.tree-toolbar .secondary {
  flex: none;
  color: var(--text-muted);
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
