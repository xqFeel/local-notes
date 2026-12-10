<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api } from '@/api/client'
import { useEventsStore } from '@/stores/events'

interface LinkItem {
  doc_id: number | null
  title: string | null
  path: string | null
  anchor: string | null
  anchor_kind: string | null
  anchor_resolved: boolean
  anchor_line: number | null
  line: number | null
  resolved: boolean
}

interface UnresolvedItem {
  target_raw: string
  anchor: string | null
  line: number | null
}

interface LinksResponse {
  doc_id: number
  outgoing: LinkItem[]
  incoming: LinkItem[]
  unresolved: UnresolvedItem[]
}

interface BlockBacklink {
  doc_id: number
  title: string
  path: string
  anchor: string | null
  line: number | null
}

interface BlockBacklinksResponse {
  doc_id: number
  block_key: string
  items: BlockBacklink[]
}

const props = defineProps<{
  path?: string
  blockKey?: string
}>()

const router = useRouter()
const events = useEventsStore()

const loading = ref(false)
const error = ref('')
const incoming = ref<LinkItem[]>([])
const missing = ref<LinkItem[]>([])
const unresolved = ref<UnresolvedItem[]>([])
const blockBacklinks = ref<BlockBacklink[]>([])

let requestToken = 0
let reloadTimer: number | undefined

const hasContent = computed(
  () =>
    incoming.value.length +
      missing.value.length +
      unresolved.value.length +
      blockBacklinks.value.length >
    0,
)

function clear() {
  incoming.value = []
  missing.value = []
  unresolved.value = []
  blockBacklinks.value = []
}

async function load() {
  if (!props.path) {
    clear()
    return
  }

  const token = ++requestToken
  loading.value = true
  error.value = ''
  try {
    const document = await api.get<{ id: number }>(
      `/docs/by-path?path=${encodeURIComponent(props.path)}`,
    )
    const links = await api.get<LinksResponse>(`/docs/${document.id}/links`)
    if (token !== requestToken) return

    incoming.value = links.incoming.slice(0, 100)
    missing.value = links.outgoing
      .filter((item) => item.anchor_kind === 'missing')
      .slice(0, 100)
    unresolved.value = links.unresolved.slice(0, 100)
    blockBacklinks.value = []

    if (props.blockKey) {
      try {
        const result = await api.get<BlockBacklinksResponse>(
          `/docs/${document.id}/blocks/${encodeURIComponent(props.blockKey)}/backlinks`,
        )
        if (token === requestToken) {
          blockBacklinks.value = result.items
        }
      } catch {
        // The block may not be indexed yet (unsaved edit).
      }
    }
  } catch (err) {
    if (token === requestToken) {
      error.value = err instanceof Error ? err.message : '加载链接失败'
    }
  } finally {
    if (token === requestToken) {
      loading.value = false
    }
  }
}

function openSource(item: { path: string | null; line: number | null }) {
  if (!item.path) return
  void router.push({
    name: 'document',
    params: { pathMatch: item.path.split('/') },
    query: item.line ? { line: String(item.line) } : {},
    hash: '',
  })
}

function jumpToLine(line: number | null) {
  if (!line || !props.path) return
  void router.push({
    name: 'document',
    params: { pathMatch: props.path.split('/') },
    query: { line: String(line) },
    hash: '',
  })
}

function scheduleLoad() {
  window.clearTimeout(reloadTimer)
  reloadTimer = window.setTimeout(() => {
    void load()
  }, 200)
}

onMounted(() => {
  void load()
})

watch([() => props.path, () => props.blockKey, () => events.version], scheduleLoad)
</script>

<template>
  <div class="links-panel">
    <p v-if="error" class="panel-error">{{ error }}</p>
    <p v-else-if="loading && !hasContent" class="placeholder">加载链接…</p>

    <section v-if="blockKey" class="link-section">
      <h3 class="link-section-title">
        当前块 <code>^{{ blockKey }}</code> 反链
      </h3>
      <p v-if="blockBacklinks.length === 0" class="placeholder">该块暂无入链。</p>
      <ul v-else class="link-list">
        <li v-for="item in blockBacklinks" :key="`${item.path}:${item.line}`">
          <button class="link-item" @click="openSource(item)">
            <span class="link-title">{{ item.title }}</span>
            <span class="link-meta">{{ item.path }} · 第 {{ item.line }} 行</span>
          </button>
        </li>
      </ul>
    </section>

    <section v-if="missing.length" class="link-section">
      <h3 class="link-section-title">失效锚点 · {{ missing.length }}</h3>
      <ul class="link-list">
        <li v-for="item in missing" :key="`${item.line}:${item.anchor}`">
          <button class="link-item" @click="jumpToLine(item.line)">
            <span class="link-anchor">{{ item.anchor }}</span>
            <span class="link-meta">本文件第 {{ item.line }} 行</span>
          </button>
        </li>
      </ul>
    </section>

    <section v-if="unresolved.length" class="link-section">
      <h3 class="link-section-title">未解析文档 · {{ unresolved.length }}</h3>
      <ul class="link-list">
        <li v-for="item in unresolved" :key="`${item.line}:${item.target_raw}`">
          <button class="link-item" @click="jumpToLine(item.line)">
            <span class="link-title">{{ item.target_raw }}</span>
            <span class="link-meta">本文件第 {{ item.line }} 行</span>
          </button>
        </li>
      </ul>
    </section>

    <section class="link-section">
      <h3 class="link-section-title">文档反链 · {{ incoming.length }}</h3>
      <p v-if="incoming.length === 0" class="placeholder">暂无文档反链。</p>
      <ul v-else class="link-list">
        <li v-for="item in incoming" :key="`${item.doc_id}:${item.line}`">
          <button class="link-item" @click="openSource(item)">
            <span class="link-title">{{ item.title }}</span>
            <span class="link-meta">{{ item.path }} · 第 {{ item.line }} 行</span>
            <span v-if="item.anchor" class="link-anchor">指向 {{ item.anchor }}</span>
          </button>
        </li>
      </ul>
    </section>

    <p v-if="!loading && !hasContent && !blockKey" class="placeholder">
      当前文档暂无链接关系。
    </p>
  </div>
</template>

<style scoped>
.links-panel {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  height: 100%;
  min-height: 0;
  overflow: auto;
}

.link-section {
  min-width: 0;
}

.link-section-title {
  margin: 0 0 0.375rem;
  color: var(--text-muted);
  font-size: 0.75rem;
  font-weight: 600;
}

.link-section-title code {
  padding: 0 0.2em;
  border-radius: 0.2rem;
  background: var(--code-bg);
  color: var(--code-text);
  font-size: 0.6875rem;
}

.link-list {
  margin: 0;
  padding: 0;
}

.link-list li {
  list-style: none;
}

.link-item {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  width: 100%;
  padding: 0.4rem;
  border: none;
  border-radius: 0.25rem;
  background: none;
  text-align: left;
}

.link-item:hover {
  background: var(--surface-hover);
}

.link-title {
  color: var(--text);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.link-meta {
  color: var(--text-faint);
  font-size: 0.6875rem;
  overflow-wrap: anywhere;
}

.link-anchor {
  color: var(--accent);
  font-size: 0.6875rem;
  overflow-wrap: anywhere;
}

.panel-error {
  margin: 0;
  color: var(--danger);
  font-size: 0.75rem;
}
</style>
