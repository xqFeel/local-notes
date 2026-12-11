<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { CommandPaletteDialog, type Command } from 'vue-cmdk-palette'
import { useCommandSources } from 'vue-cmdk-palette/sources'
import 'vue-cmdk-palette/style.css'

import { useTreeStore, type TreeNode } from '@/stores/tree'
import { readRecentDocs, rememberRecentDoc } from '@/utils/recent'

interface SearchResponse {
  items: Array<{
    doc_id: number
    title: string
    path: string
    snippet: string
  }>
}

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const router = useRouter()
const tree = useTreeStore()
const query = ref('')

const openModel = computed({
  get: () => props.open,
  set: (value: boolean) => emit('update:open', value),
})

function flatten(nodes: TreeNode[]): TreeNode[] {
  const result: TreeNode[] = []
  for (const node of nodes) {
    result.push(node)
    if (node.children?.length) result.push(...flatten(node.children))
  }
  return result
}

function fallbackTitle(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.(md|markdown)$/i, '')
}

function documentCommand(path: string, title: string, group: string): Command {
  return {
    kind: 'action',
    id: `doc:${path}`,
    label: title,
    hint: path,
    group,
    keywords: [path],
    perform: () => {
      rememberRecentDoc(path)
      openModel.value = false
      void router.push({ name: 'document', params: { pathMatch: path.split('/') } })
    },
  }
}

const recentCommands = computed<Command[]>(() => {
  const files = flatten(tree.nodes).filter(
    (node) => node.type === 'file' && node.is_markdown !== false,
  )
  const byPath = new Map(files.map((node) => [node.path, node]))
  // Ignore remembered paths whose files are gone, e.g. after a delete.
  const stored = readRecentDocs().filter((path) => byPath.has(path))
  const paths = stored.length
    ? stored
    : files
        .sort((a, b) => (b.mtime_ns ?? 0) - (a.mtime_ns ?? 0))
        .slice(0, 8)
        .map((node) => node.path)

  return paths.map((path) => {
    const node = byPath.get(path)
    const title = node?.name?.replace(/\.(md|markdown)$/i, '') || fallbackTitle(path)
    return documentCommand(path, title, '最近文档')
  })
})

const commands = computed(() => (query.value.trim() ? [] : recentCommands.value))

const { results, searching } = useCommandSources(query, [
  {
    id: 'documents',
    group: '搜索结果',
    debounce: 200,
    minLength: 1,
    limit: 10,
    search: async (value, { signal }) => {
      const response = await fetch(
        `/api/search?q=${encodeURIComponent(value)}&limit=10`,
        { signal },
      )
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as SearchResponse
      return data.items.map((item) => documentCommand(item.path, item.title, '搜索结果'))
    },
  },
], { cache: false })

const labels = {
  placeholder: '搜索文档，或选择最近文档…',
  empty: '没有匹配结果',
  emptyHint: '试试其他关键词',
  loading: '搜索中…',
  recent: '最近文档',
  all: '全部',
  open: '打开',
  run: '打开',
  move: '移动',
  back: '返回',
  toggle: '打开 / 关闭',
  clear: '清除',
  scope: '范围',
  noSelection: '没有结果',
  results: '{count} 个结果',
  resultsOne: '1 个结果',
  forget: '从最近中移除',
  pinned: '已固定',
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    query.value = ''
    if (!tree.loaded) void tree.load()
  },
)
</script>

<template>
  <CommandPaletteDialog
    v-model:open="openModel"
    v-model:query="query"
    :commands="commands"
    :results="results"
    :searching="searching"
    :max-results="10"
    :group-order="['最近文档', '搜索结果']"
    :recents="false"
    :pins="false"
    :labels="labels"
    hotkey="mod+k"
  />
</template>
