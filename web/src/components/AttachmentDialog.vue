<script setup lang="ts">
export interface AttachmentItem {
  name: string
  path: string
  size: number
  referenced: boolean
}

defineProps<{
  open: boolean
  items: AttachmentItem[]
  assetsPath: string
}>()

const emit = defineEmits<{
  close: []
  reveal: [path: string]
}>()

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="attachment-overlay" @keydown.esc="emit('close')">
      <div class="attachment-panel" role="dialog" aria-modal="true">
        <header class="attachment-head">
          <h2>相关附件</h2>
          <button type="button" class="attachment-close" aria-label="关闭" @click="emit('close')">
            ×
          </button>
        </header>

        <p v-if="assetsPath" class="attachment-assets">
          <span>assets 目录：{{ assetsPath }}</span>
          <button type="button" class="link-button" @click="emit('reveal', assetsPath)">
            打开
          </button>
        </p>

        <ul v-if="items.length" class="attachment-list">
          <li v-for="item in items" :key="item.path">
            <button type="button" class="attachment-row" @click="emit('reveal', item.path)">
              <span class="attachment-name">{{ item.name }}</span>
              <span class="attachment-meta">
                {{ formatSize(item.size) }}
                <span v-if="item.referenced" class="attachment-used">已引用</span>
                <span v-else class="attachment-unused">未引用</span>
              </span>
            </button>
          </li>
        </ul>
        <p v-else class="attachment-empty">当前文档没有附件。</p>

        <footer class="attachment-foot">
          <button type="button" @click="emit('close')">关闭</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.attachment-overlay {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgb(0 0 0 / 35%);
}

.attachment-panel {
  display: flex;
  flex-direction: column;
  width: min(520px, 100%);
  max-height: min(70vh, 520px);
  padding: 1rem;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--bg-elevated);
  box-shadow: 0 18px 60px rgb(0 0 0 / 24%);
}

.attachment-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.attachment-head h2 {
  margin: 0;
  font-size: 0.9375rem;
}

.attachment-close {
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
}

.attachment-assets {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0.75rem 0 0;
  color: var(--text-muted);
  font-size: 0.75rem;
  overflow-wrap: anywhere;
}

.attachment-list {
  margin: 0.75rem 0 0;
  padding: 0;
  overflow: auto;
  list-style: none;
}

.attachment-list li + li {
  margin-top: 0.25rem;
}

.attachment-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  width: 100%;
  padding: 0.5rem 0.6rem;
  border: 1px solid var(--border);
  border-radius: 0.45rem;
  background: var(--surface);
  color: var(--text);
  text-align: left;
  cursor: pointer;
}

.attachment-row:hover {
  border-color: var(--border-strong);
  background: var(--surface-hover);
}

.attachment-name {
  min-width: 0;
  overflow: hidden;
  font-size: 0.8125rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.attachment-meta {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 0.4rem;
  color: var(--text-faint);
  font-size: 0.7rem;
}

.attachment-used {
  color: var(--success);
}

.attachment-unused {
  color: var(--text-faint);
}

.attachment-empty {
  margin: 1rem 0;
  color: var(--text-muted);
  font-size: 0.8125rem;
}

.attachment-foot {
  display: flex;
  justify-content: flex-end;
  margin-top: 0.875rem;
}

.attachment-foot button {
  background: var(--surface);
  color: var(--text-muted);
}
</style>
