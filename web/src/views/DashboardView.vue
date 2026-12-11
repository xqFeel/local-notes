<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api } from '@/api/client'
import BrandLogo from '@/components/BrandLogo.vue'
import { useEventsStore } from '@/stores/events'
import { useTreeStore, type TreeNode } from '@/stores/tree'

interface Stats {
  documents: number
  tags: number
  links: number
  unresolved: number
  indexed_at: string | null
}

interface TagItem {
  name: string
  count: number
}

const router = useRouter()
const events = useEventsStore()
const tree = useTreeStore()

const stats = ref<Stats | null>(null)
const tags = ref<TagItem[]>([])
const recent = ref<TreeNode[]>([])
const loading = ref(true)

const documentCount = computed(() => stats.value?.documents ?? recent.value.length)

function flatten(nodes: TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) =>
    node.type === 'dir' ? flatten(node.children ?? []) : [node],
  )
}

function formatDate(value?: number): string {
  if (!value) return ''
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value / 1_000_000))
}

function openDocument(path: string) {
  void router.push({ name: 'document', params: { pathMatch: path.split('/') } })
}

function createDocument() {
  window.dispatchEvent(new CustomEvent('custom-notes:create-doc'))
}

async function load() {
  loading.value = true
  try {
    const [statsData, tagsData] = await Promise.all([
      api.get<Stats>('/stats'),
      api.get<{ items: TagItem[] }>('/tags'),
    ])
    stats.value = statsData
    tags.value = tagsData.items.slice(0, 10)
  } catch {
    stats.value = null
    tags.value = []
  }

  if (!tree.loaded) await tree.load()
  recent.value = flatten(tree.nodes)
    .filter((node) => node.type === 'file' && node.is_markdown !== false)
    .sort((left, right) => (right.mtime_ns ?? 0) - (left.mtime_ns ?? 0))
    .slice(0, 6)
  loading.value = false
}

watch(
  () => events.version,
  () => {
    void load()
  },
)

onMounted(() => {
  void load()
})
</script>

<template>
  <section class="dashboard">
    <header class="dashboard-hero">
      <div class="hero-brand">
        <span class="hero-mark"><BrandLogo :size="70" /></span>
        <div>
          <h1>知笺</h1>
          <p>本地优先的 Markdown 知识库</p>
        </div>
      </div>
      <button type="button" class="hero-action" @click="createDocument">
        新建文档
      </button>
    </header>

    <div v-if="loading" class="dashboard-loading">正在整理工作台…</div>

    <template v-else-if="documentCount === 0">
      <div class="dashboard-empty">
        <span class="empty-kicker">从这里开始</span>
        <h2>还没有文档</h2>
        <p>写下第一篇笔记，让 @ 引用和图谱把知识连起来。</p>
        <button type="button" class="empty-action" @click="createDocument">
          新建第一篇文档
        </button>
        <div class="empty-features">
          <span>Markdown 文件优先</span>
          <span>@ 引用本地文档</span>
          <span>自动生成知识图谱</span>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="stats-grid">
        <article class="stat-card">
          <span class="stat-label">文档</span>
          <strong>{{ stats?.documents ?? recent.length }}</strong>
          <span class="stat-note">Markdown 文件</span>
        </article>
        <article class="stat-card">
          <span class="stat-label">标签</span>
          <strong>{{ stats?.tags ?? 0 }}</strong>
          <span class="stat-note">主题分类</span>
        </article>
        <article class="stat-card">
          <span class="stat-label">关联</span>
          <strong>{{ stats?.links ?? 0 }}</strong>
          <span class="stat-note">已解析引用</span>
        </article>
        <article class="stat-card" :class="{ warning: (stats?.unresolved ?? 0) > 0 }">
          <span class="stat-label">待解析</span>
          <strong>{{ stats?.unresolved ?? 0 }}</strong>
          <span class="stat-note">未找到目标</span>
        </article>
      </div>

      <div class="dashboard-columns">
        <section class="dashboard-panel">
          <div class="panel-head">
            <h2>最近文档</h2>
            <span class="panel-meta">按修改时间</span>
          </div>
          <ul v-if="recent.length" class="recent-list">
            <li v-for="item in recent" :key="item.path">
              <button type="button" class="recent-item" @click="openDocument(item.path)">
                <span class="recent-title">{{ item.name.replace(/\.(md|markdown)$/i, '') }}</span>
                <span class="recent-path">{{ item.path }}</span>
                <span class="recent-date">{{ formatDate(item.mtime_ns) }}</span>
              </button>
            </li>
          </ul>
          <p v-else class="panel-empty">索引中还没有文档。</p>
        </section>

        <section class="dashboard-panel">
          <div class="panel-head">
            <h2>标签</h2>
            <span class="panel-meta">{{ stats?.tags ?? 0 }} 个</span>
          </div>
          <div v-if="tags.length" class="tag-list">
            <span v-for="tag in tags" :key="tag.name" class="tag-chip">
              #{{ tag.name }}
              <small>{{ tag.count }}</small>
            </span>
          </div>
          <p v-else class="panel-empty">还没有标签。</p>

          <div class="index-note">
            <span class="index-dot" :class="{ busy: loading }" />
            {{ loading ? '正在同步索引…' : '索引已就绪' }}
          </div>
        </section>
      </div>
    </template>
  </section>
</template>

<style scoped>
.dashboard {
  height: 100%;
  padding: clamp(1.5rem, 4vw, 3rem);
  overflow: auto;
  background:
    radial-gradient(circle at 85% 0%, color-mix(in srgb, var(--accent) 9%, transparent), transparent 32rem),
    var(--bg);
}

.dashboard-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  max-width: 1040px;
  margin: 0 auto 1.75rem;
}

.hero-brand {
  display: flex;
  align-items: center;
  gap: 0.85rem;
}

.hero-mark {
  display: flex;
  color: var(--accent);
}

.hero-brand h1 {
  margin: 0;
  font-size: clamp(1.35rem, 2.2vw, 1.7rem);
  letter-spacing: 0.08em;
}

.hero-brand p {
  margin: 0.15rem 0 0;
  color: var(--text-muted);
  font-size: 0.78rem;
}

.hero-action,
.empty-action {
  border: 1px solid var(--accent);
  border-radius: 0.5rem;
  background: var(--accent);
  color: var(--accent-text);
  font-size: 0.8125rem;
}

.hero-action {
  padding: 0.5rem 0.9rem;
}

.hero-action:hover,
.empty-action:hover {
  border-color: var(--accent-hover);
  background: var(--accent-hover);
}

.dashboard-loading {
  margin: clamp(2rem, 8vh, 5rem) auto 0;
  color: var(--text-muted);
  font-size: 0.8rem;
  text-align: center;
}

.dashboard-empty {
  max-width: 640px;
  margin: clamp(2rem, 8vh, 6rem) auto 0;
  padding: clamp(1.5rem, 4vw, 3rem);
  border: 1px solid var(--border);
  border-radius: 1rem;
  background: var(--bg-elevated);
  box-shadow: 0 20px 60px rgb(0 0 0 / 8%);
  text-align: center;
}

.empty-kicker {
  color: var(--accent);
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.dashboard-empty h2 {
  margin: 0.45rem 0 0;
  font-size: 1.45rem;
}

.dashboard-empty p {
  max-width: 32rem;
  margin: 0.6rem auto 1.25rem;
  color: var(--text-muted);
  font-size: 0.85rem;
  line-height: 1.7;
}

.empty-action {
  padding: 0.6rem 1.1rem;
}

.empty-features {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.5rem;
  margin-top: 1.5rem;
  color: var(--text-faint);
  font-size: 0.72rem;
}

.empty-features span {
  padding: 0.3rem 0.6rem;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 0.75rem;
  max-width: 1040px;
  margin: 0 auto 1rem;
}

.stat-card {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding: 0.9rem 1rem;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--bg-elevated);
}

.stat-label {
  color: var(--text-muted);
  font-size: 0.72rem;
}

.stat-card strong {
  font-size: 1.6rem;
  font-weight: 650;
  line-height: 1.2;
}

.stat-note {
  color: var(--text-faint);
  font-size: 0.68rem;
}

.stat-card.warning strong {
  color: var(--danger);
}

.dashboard-columns {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(240px, 0.9fr);
  gap: 0.75rem;
  max-width: 1040px;
  margin: 0 auto;
}

.dashboard-panel {
  min-width: 0;
  padding: 0.9rem;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--bg-elevated);
}

.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.6rem;
}

.panel-head h2 {
  margin: 0;
  font-size: 0.85rem;
}

.panel-meta {
  color: var(--text-faint);
  font-size: 0.68rem;
}

.recent-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.recent-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  width: 100%;
  padding: 0.55rem 0.5rem;
  border: 0;
  border-radius: 0.45rem;
  background: transparent;
  color: var(--text);
  text-align: left;
  cursor: pointer;
}

.recent-item:hover {
  background: var(--surface-hover);
}

.recent-title {
  overflow: hidden;
  font-size: 0.8rem;
  font-weight: 550;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recent-path {
  grid-column: 1;
  overflow: hidden;
  color: var(--text-faint);
  font-size: 0.68rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recent-date {
  grid-column: 2;
  grid-row: 1 / span 2;
  align-self: center;
  color: var(--text-faint);
  font-size: 0.65rem;
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.45rem;
  border-radius: 999px;
  background: var(--tag-bg);
  color: var(--tag-text);
  font-size: 0.7rem;
}

.tag-chip small {
  opacity: 0.65;
}

.panel-empty {
  margin: 0.5rem 0;
  color: var(--text-faint);
  font-size: 0.72rem;
}

.index-note {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin-top: 0.85rem;
  padding-top: 0.65rem;
  border-top: 1px solid var(--border);
  color: var(--text-faint);
  font-size: 0.68rem;
}

.index-dot {
  width: 0.4rem;
  height: 0.4rem;
  border-radius: 50%;
  background: var(--success);
}

.index-dot.busy {
  background: var(--warning);
}

@media (max-width: 760px) {
  .dashboard-columns {
    grid-template-columns: 1fr;
  }

  .dashboard-hero {
    align-items: flex-start;
  }
}
</style>
