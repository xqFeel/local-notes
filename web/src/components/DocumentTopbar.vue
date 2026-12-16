<script setup lang="ts">
import { Dropdown } from 'floating-vue'
import { computed, ref } from 'vue'

export type ViewMode = 'document' | 'source' | 'graph' | 'activity'

const props = withDefaults(
  defineProps<{
    view: ViewMode
    title: string
    dirty?: boolean
    saving?: boolean
    conflict?: boolean
    hasSaved?: boolean
    canDownload?: boolean
    hasAttachments?: boolean
  }>(),
  {
    dirty: false,
    saving: false,
    conflict: false,
    hasSaved: false,
    canDownload: true,
    hasAttachments: false,
  },
)

const emit = defineEmits<{
  'change-view': [view: ViewMode]
  'edit-title': []
  download: []
  rename: []
  attachments: []
  delete: []
}>()

const more = ref<InstanceType<typeof Dropdown> | null>(null)

const status = computed(() => {
  if (props.conflict) return { key: 'conflict', label: '冲突：未写入' }
  if (props.saving) return { key: 'saving', label: '保存中…' }
  if (props.dirty) return { key: 'dirty', label: '未保存' }
  if (props.hasSaved) return { key: 'saved', label: '已保存' }
  return { key: 'clean', label: '未修改' }
})

function hideMore() {
  ;(more.value as unknown as { hide: () => void } | null)?.hide()
}

function run(action: 'rename' | 'attachments' | 'delete') {
  hideMore()
  if (action === 'rename') emit('rename')
  else if (action === 'attachments') emit('attachments')
  else emit('delete')
}
</script>

<template>
  <header class="doc-topbar">
    <div class="topbar-left">
      <div class="view-switch" role="tablist" aria-label="视图">
        <button
          type="button"
          title="源码"
          aria-label="源码"
          :class="{ active: view === 'source' }"
          @click="emit('change-view', 'source')"
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
        <button
          type="button"
          title="文档"
          aria-label="文档"
          :class="{ active: view === 'document' }"
          @click="emit('change-view', 'document')"
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M4 2.5h5l3 3v8H4z"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linejoin="round"
            />
            <path
              d="M9 2.5v3h3M6 8.5h4M6 11h4"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </button>
        <button
          type="button"
          title="图谱"
          aria-label="图谱"
          :class="{ active: view === 'graph' }"
          @click="emit('change-view', 'graph')"
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="3.5" r="1.5" stroke="currentColor" stroke-width="1.3" />
            <circle cx="3.5" cy="12" r="1.5" stroke="currentColor" stroke-width="1.3" />
            <circle cx="12.5" cy="12" r="1.5" stroke="currentColor" stroke-width="1.3" />
            <path
              d="M8 5v2.6M7.3 8.2 4.2 10.7M8.7 8.2l3.1 2.5"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linecap="round"
            />
          </svg>
        </button>
        <button
          type="button"
          title="实现图"
          aria-label="实现图"
          :class="{ active: view === 'activity' }"
          @click="emit('change-view', 'activity')"
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="2.2" y="2.4" width="4.6" height="3.2" rx="0.6" stroke="currentColor" stroke-width="1.2" />
            <rect x="9.2" y="10.2" width="4.6" height="3.2" rx="0.6" stroke="currentColor" stroke-width="1.2" />
            <path
              d="M4.5 5.6v3.1h7v1.5M11.5 8.7 9.2 10.2"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </div>

      <template v-if="view !== 'activity'">
        <span class="topbar-divider" />
        <span class="doc-title" :title="title">{{ title }}</span>
        <span class="status-dot" :class="`dot-${status.key}`" :title="status.label" />

        <button
          type="button"
          class="icon-button"
          aria-label="修改标题"
          title="修改标题"
          @click="emit('edit-title')"
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="m14.5 5.5 4 4M5 19l3.5-.75L19 7.75a1.77 1.77 0 0 0-2.5-2.5L6.25 15.5 5 19Z"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>

        <Dropdown
          ref="more"
          placement="bottom-end"
          :distance="4"
          :triggers="['click']"
          popper-class="topbar-menu-popper"
        >
          <button
            type="button"
            class="icon-button"
            aria-label="更多"
            title="更多"
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="5" cy="12" r="1.5" fill="currentColor" />
              <circle cx="12" cy="12" r="1.5" fill="currentColor" />
              <circle cx="19" cy="12" r="1.5" fill="currentColor" />
            </svg>
          </button>
          <template #popper>
            <div class="topbar-menu">
              <button type="button" @click="run('rename')">重命名</button>
              <button v-if="hasAttachments" type="button" @click="run('attachments')">
                显示相关附件
              </button>
              <div class="topbar-menu-divider" />
              <button type="button" class="danger" @click="run('delete')">删除</button>
            </div>
          </template>
        </Dropdown>
      </template>
    </div>

    <div v-if="view !== 'activity'" class="topbar-right">
      <button
        type="button"
        class="download-button"
        :disabled="!canDownload"
        @click="emit('download')"
      >
        下载
      </button>
    </div>
  </header>
</template>

<style scoped>
.doc-topbar {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  min-height: 3.25rem;
  padding: 0.5rem 0.875rem;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}

.view-switch {
  display: flex;
  gap: 0.125rem;
  padding: 0.125rem;
  border-radius: 0.5rem;
  background: var(--bg);
}

.view-switch button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.5rem;
  padding: 0;
  border: none;
  border-radius: 0.375rem;
  background: transparent;
  color: var(--text-muted);
}

.view-switch button svg {
  width: 1rem;
  height: 1rem;
}

.view-switch button.active {
  background: var(--surface-hover);
  color: var(--text);
  font-weight: 600;
}

.topbar-divider {
  width: 1px;
  height: 1.25rem;
  background: var(--border);
}

.doc-title {
  max-width: min(38vw, 30rem);
  overflow: hidden;
  color: var(--text);
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-dot {
  width: 0.625rem;
  height: 0.625rem;
  flex: none;
  border-radius: 50%;
  background: var(--success);
  transition:
    background 160ms ease,
    box-shadow 160ms ease;
}

.dot-clean {
  background: var(--success);
}

.dot-dirty {
  background: radial-gradient(circle at 35% 35%, #ffb3b3, #e5484d 72%);
  box-shadow:
    0 0 0 3px rgb(229 72 77 / 14%),
    0 0 9px rgb(229 72 77 / 55%);
}

.dot-saved {
  background: var(--success);
}

.dot-conflict {
  background: var(--danger);
}

.dot-saving {
  background: radial-gradient(circle at 35% 35%, #ffb3b3, #e5484d 72%);
  box-shadow:
    0 0 0 3px rgb(229 72 77 / 14%),
    0 0 9px rgb(229 72 77 / 55%);
  animation: dot-pulse 1s ease-in-out infinite;
}

@keyframes dot-pulse {
  50% {
    opacity: 0.35;
  }
}

.icon-button {
  display: inline-flex;
  width: 1.75rem;
  height: 1.75rem;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: none;
  border-radius: 0.375rem;
  background: transparent;
  color: var(--text-muted);
}

.icon-button:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.icon-button svg {
  width: 1rem;
  height: 1rem;
}

.download-button {
  padding: 0.25rem 0.5rem;
  color: var(--text-muted);
  font-size: 0.75rem;
}

.topbar-right {
  flex: none;
}

.topbar-menu {
  display: flex;
  min-width: 9rem;
  flex-direction: column;
  padding: 0.25rem;
}

.topbar-menu button {
  padding: 0.375rem 0.5rem;
  border: none;
  border-radius: 0.25rem;
  background: transparent;
  font-size: 0.8125rem;
  text-align: left;
}

.topbar-menu button:hover {
  background: var(--surface-hover);
}

.topbar-menu button.danger {
  color: var(--danger);
}

.topbar-menu-divider {
  height: 1px;
  margin: 0.25rem;
  background: var(--border);
}
</style>
