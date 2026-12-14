<script setup lang="ts">
defineProps<{
  open: boolean
  text: string
  count: number
}>()

const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="glossary-overlay" @keydown.esc="emit('close')">
      <div class="glossary-dialog" role="dialog" aria-modal="true" aria-label="生成结果">
        <header class="dialog-head">
          <div>
            <h2>生成结果</h2>
            <span class="dialog-meta">{{ count }} 个术语</span>
          </div>
          <button
            type="button"
            class="dialog-close"
            aria-label="关闭"
            @click="emit('close')"
          >
            ×
          </button>
        </header>

        <pre class="result-text">{{ text }}</pre>

        <footer class="dialog-foot">
          <button type="button" @click="emit('close')">关闭</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.glossary-overlay {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgb(0 0 0 / 35%);
}

.glossary-dialog {
  display: flex;
  width: min(640px, 92vw);
  max-height: 80vh;
  flex-direction: column;
  gap: 0.7rem;
  padding: 1rem;
  border: 1px solid var(--border);
  border-radius: 0.8rem;
  background: var(--bg-elevated);
  box-shadow: 0 24px 64px rgb(0 0 0 / 22%);
}

.dialog-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.5rem;
}

.dialog-head h2 {
  margin: 0;
  font-size: 0.95rem;
}

.dialog-meta {
  color: var(--text-faint);
  font-size: 0.68rem;
}

.dialog-close {
  width: 1.5rem;
  height: 1.5rem;
  padding: 0;
  border: none;
  border-radius: 0.3rem;
  background: transparent;
  color: var(--text-muted);
  font-size: 1rem;
}

.dialog-close:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.result-text {
  flex: 1;
  min-height: 6rem;
  margin: 0;
  padding: 0.7rem 0.8rem;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 0.45rem;
  background: var(--code-bg);
  color: var(--code-text);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 0.78rem;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}

.dialog-foot {
  display: flex;
  justify-content: flex-end;
}

.dialog-foot button {
  padding: 0.4rem 0.8rem;
  border: 1px solid var(--border);
  border-radius: 0.4rem;
  background: var(--surface);
  color: var(--text);
  font-size: 0.75rem;
}

.dialog-foot button:hover {
  background: var(--surface-hover);
}
</style>
