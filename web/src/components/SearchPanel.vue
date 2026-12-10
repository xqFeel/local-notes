<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api } from '@/api/client'

interface SearchItem {
  doc_id: number
  title: string
  path: string
  snippet: string
  score: number
}

interface SearchResponse {
  items: SearchItem[]
  total: number
}

const router = useRouter()
const query = ref('')
const items = ref<SearchItem[]>([])
const loading = ref(false)
const searched = ref(false)
const error = ref('')

let timer: number | undefined

watch(query, () => {
  window.clearTimeout(timer)
  const value = query.value.trim()
  if (!value) {
    items.value = []
    searched.value = false
    error.value = ''
    return
  }
  timer = window.setTimeout(() => {
    void search()
  }, 250)
})

async function search() {
  const value = query.value.trim()
  if (!value) return
  loading.value = true
  error.value = ''
  try {
    const data = await api.get<SearchResponse>(
      `/search?q=${encodeURIComponent(value)}&limit=30`,
    )
    items.value = data.items
    searched.value = true
  } catch (err) {
    error.value = err instanceof Error ? err.message : '搜索失败'
  } finally {
    loading.value = false
  }
}

function open(item: SearchItem) {
  void router.push({ name: 'document', params: { pathMatch: item.path.split('/') } })
}

function snippetHtml(value: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }
  return value
    .replace(/[&<>"']/g, (char) => map[char] ?? char)
    .replace(/&lt;em&gt;/g, '<em>')
    .replace(/&lt;\/em&gt;/g, '</em>')
}
</script>

<template>
  <div class="search-panel">
    <input v-model="query" class="search-input" placeholder="搜索标题或正文">

    <p v-if="error" class="panel-error">{{ error }}</p>
    <p v-else-if="loading" class="placeholder">搜索中…</p>
    <p v-else-if="searched && items.length === 0" class="placeholder">没有匹配结果</p>

    <ul v-else class="result-list">
      <li v-for="item in items" :key="item.path">
        <button class="result" @click="open(item)">
          <span class="result-title">{{ item.title }}</span>
          <span class="result-path">{{ item.path }}</span>
          <!-- eslint-disable-next-line vue/no-v-html -->
          <span class="result-snippet" v-html="snippetHtml(item.snippet)" />
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.search-panel {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-height: 0;
  height: 100%;
}

.search-input {
  width: 100%;
  font-size: 0.8125rem;
}

.result-list {
  margin: 0;
  padding: 0;
  overflow: auto;
  min-height: 0;
}

.result-list li {
  list-style: none;
}

.result {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  width: 100%;
  padding: 0.4rem;
  border: none;
  background: none;
  text-align: left;
  border-radius: 0.25rem;
}

.result:hover {
  background: var(--surface-hover);
}

.result-title {
  font-weight: 600;
  color: var(--text);
}

.result-path {
  color: var(--text-faint);
  font-size: 0.6875rem;
  overflow-wrap: anywhere;
}

.result-snippet {
  color: var(--text-muted);
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}

.result-snippet :deep(em) {
  color: var(--accent);
  font-style: normal;
  font-weight: 600;
}

.panel-error {
  margin: 0;
  color: var(--danger);
  font-size: 0.75rem;
}
</style>
