<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api } from '@/api/client'
import { useEventsStore } from '@/stores/events'

interface TagItem {
  name: string
  count: number
}

interface DocItem {
  doc_id: number
  title: string
  path: string
  snippet: string
}

const router = useRouter()
const events = useEventsStore()

const tags = ref<TagItem[]>([])
const docs = ref<DocItem[]>([])
const selected = ref('')
const loading = ref(false)
const error = ref('')

async function loadTags() {
  try {
    const data = await api.get<{ items: TagItem[] }>('/tags')
    tags.value = data.items
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载标签失败'
  }
}

async function selectTag(name: string) {
  if (selected.value === name) {
    selected.value = ''
    docs.value = []
    return
  }

  selected.value = name
  loading.value = true
  error.value = ''
  try {
    const data = await api.get<{ items: DocItem[] }>(
      `/tags/${encodeURIComponent(name)}/docs?limit=50`,
    )
    docs.value = data.items
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载标签文档失败'
  } finally {
    loading.value = false
  }
}

function open(item: DocItem) {
  void router.push({ name: 'document', params: { pathMatch: item.path.split('/') } })
}

onMounted(() => {
  void loadTags()
})

watch(
  () => events.version,
  () => {
    if (events.lastEvent?.type === 'graph.invalidated') {
      void loadTags()
    }
  },
)
</script>

<template>
  <div class="tag-panel">
    <p v-if="error" class="panel-error">{{ error }}</p>
    <p v-else-if="tags.length === 0" class="placeholder">还没有标签。</p>

    <ul class="tag-list">
      <li v-for="tag in tags" :key="tag.name">
        <button
          class="tag-item"
          :class="{ active: selected === tag.name }"
          @click="selectTag(tag.name)"
        >
          <span class="tag-name">{{ tag.name }}</span>
          <span class="tag-count">{{ tag.count }}</span>
        </button>
      </li>
    </ul>

    <div v-if="selected" class="tag-docs">
      <p class="tag-docs-title">{{ selected }} 下的文档</p>
      <p v-if="loading" class="placeholder">加载中…</p>
      <ul v-else class="result-list">
        <li v-for="item in docs" :key="item.path">
          <button class="result" @click="open(item)">
            <span class="result-title">{{ item.title }}</span>
            <span class="result-path">{{ item.path }}</span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.tag-panel {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-height: 0;
  height: 100%;
  overflow: auto;
}

.tag-list {
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}

.tag-list li {
  list-style: none;
}

.tag-item {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.125rem 0.5rem;
  border: none;
  border-radius: 999px;
  background: var(--tag-bg);
  color: var(--tag-text);
  font-size: 0.75rem;
}

.tag-item.active {
  background: var(--accent);
  color: var(--accent-text);
}

.tag-count {
  opacity: 0.75;
  font-size: 0.6875rem;
}

.tag-docs {
  min-height: 0;
}

.tag-docs-title {
  margin: 0.25rem 0 0.375rem;
  color: var(--text-muted);
  font-size: 0.75rem;
}

.result-list {
  margin: 0;
  padding: 0;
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

.panel-error {
  margin: 0;
  color: var(--danger);
  font-size: 0.75rem;
}
</style>
