<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api } from '@/api/client'

interface DocumentCardData {
  title?: string
  excerpt?: string
  path?: string
  note_id?: string | null
}

const props = withDefaults(
  defineProps<{
    open: boolean
    x: number
    y: number
    refId?: string
    path?: string
    title?: string
  }>(),
  {
    refId: '',
    path: '',
    title: '',
  },
)

const emit = defineEmits<{ close: [] }>()
const router = useRouter()

const card = ref<HTMLElement | null>(null)
const data = ref<DocumentCardData | null>(null)
const loading = ref(false)
const failed = ref(false)
const left = ref(0)
const top = ref(0)

const title = computed(() => data.value?.title || props.title || '未命名文档')
const excerpt = computed(() => data.value?.excerpt?.trim() || '暂无摘要')
const canOpen = computed(() => Boolean(data.value?.path || props.path))

function openDocument() {
  const target = data.value?.path || props.path
  if (!target) return
  emit('close')
  void router.push({ name: 'document', params: { pathMatch: target.split('/') } })
}

function place() {
  const width = card.value?.offsetWidth ?? 340
  const height = card.value?.offsetHeight ?? 180
  const margin = 12
  left.value = Math.min(
    Math.max(margin, props.x + 12),
    Math.max(margin, window.innerWidth - width - margin),
  )
  top.value = Math.min(
    Math.max(margin, props.y + 12),
    Math.max(margin, window.innerHeight - height - margin),
  )
}

async function load() {
  data.value = null
  failed.value = false
  loading.value = Boolean(props.refId || props.path)
  try {
    if (props.refId) {
      data.value = await api.get<DocumentCardData>(
        `/docs/by-ref?ref=${encodeURIComponent(props.refId)}`,
      )
    } else if (props.path) {
      data.value = await api.get<DocumentCardData>(
        `/docs/by-path?path=${encodeURIComponent(props.path)}`,
      )
    }
  } catch {
    failed.value = true
  } finally {
    loading.value = false
    await nextTick()
    place()
  }
}

watch(
  () => [props.open, props.refId, props.path] as const,
  ([open]) => {
    if (!open) return
    void nextTick(() => {
      place()
      void load()
    })
  },
  { immediate: true },
)

watch(
  () => [props.x, props.y] as const,
  () => {
    if (props.open) void nextTick(place)
  },
)

function handleOutside(event: PointerEvent) {
  if (!props.open) return
  if (card.value && event.target instanceof Node && card.value.contains(event.target)) return
  emit('close')
}

function handleKeydown(event: KeyboardEvent) {
  if (props.open && event.key === 'Escape') emit('close')
}

onMounted(() => {
  document.addEventListener('pointerdown', handleOutside, true)
  document.addEventListener('keydown', handleKeydown, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleOutside, true)
  document.removeEventListener('keydown', handleKeydown, true)
})
</script>

<template>
  <Teleport to="body">
    <article
      v-if="open"
      ref="card"
      class="doc-card"
      :style="{ left: `${left}px`, top: `${top}px` }"
      role="dialog"
      aria-label="文档预览"
    >
      <header class="doc-card-head">
        <h2 class="doc-card-title" :title="title">{{ title }}</h2>
        <span class="doc-card-actions">
          <button
            type="button"
            class="doc-card-icon doc-card-open"
            title="打开文档"
            aria-label="打开文档"
            :disabled="!canOpen"
            @click.stop="openDocument"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
              <path
                d="M4 17c1.5-6 6-9 12-9h3"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path
                d="M14.5 3.5L20 8l-5.5 4.5"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <span class="doc-card-icon" title="更多" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor">
              <circle cx="5" cy="12" r="1.7" />
              <circle cx="12" cy="12" r="1.7" />
              <circle cx="19" cy="12" r="1.7" />
            </svg>
          </span>
        </span>
      </header>
      <p class="doc-card-excerpt">
        {{ loading ? '加载中…' : failed ? '无法加载文档' : excerpt }}
      </p>
    </article>
  </Teleport>
</template>

<style scoped>
.doc-card {
  position: fixed;
  z-index: 60;
  width: min(340px, calc(100vw - 24px));
  max-height: 220px;
  padding: 0.75rem 0.9rem 0.85rem;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 0.65rem;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);
}

.doc-card-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.doc-card-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  font-size: 0.9rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.doc-card-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  color: var(--text-muted);
}

.doc-card-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  padding: 0;
  border: 0;
  border-radius: 0.35rem;
  background: transparent;
  color: var(--text-muted);
}

.doc-card-open {
  cursor: pointer;
}

.doc-card-icon:hover:not(:disabled) {
  background: var(--surface-hover);
}

.doc-card-open:disabled {
  cursor: default;
  opacity: 0.45;
}

.doc-card-excerpt {
  margin: 0.55rem 0 0;
  color: var(--text-muted);
  font-size: 0.78rem;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
