<script setup lang="ts">
import { confirmState, settleConfirm } from '@/composables/confirm'
</script>

<template>
  <Teleport to="body">
    <div v-if="confirmState" class="confirm-overlay" @keydown.esc="settleConfirm(false)">
      <div class="confirm-panel" role="dialog" aria-modal="true">
        <h2>{{ confirmState.title }}</h2>
        <p class="confirm-message">{{ confirmState.message }}</p>
        <div class="confirm-actions">
          <button type="button" class="confirm-cancel" @click="settleConfirm(false)">
            {{ confirmState.cancelText || '取消' }}
          </button>
          <button
            type="button"
            class="confirm-ok"
            :class="{ danger: confirmState.danger }"
            @click="settleConfirm(true)"
          >
            {{ confirmState.confirmText || '确定' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.confirm-overlay {
  position: fixed;
  inset: 0;
  z-index: 2100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgb(0 0 0 / 35%);
}

.confirm-panel {
  width: min(420px, 100%);
  padding: 1rem;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--bg-elevated);
  box-shadow: 0 18px 60px rgb(0 0 0 / 24%);
}

.confirm-panel h2 {
  margin: 0 0 0.5rem;
  font-size: 0.9375rem;
}

.confirm-message {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.8125rem;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 1rem;
}

.confirm-cancel {
  border-color: var(--border);
  background: var(--surface);
  color: var(--text-muted);
}

.confirm-ok {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--accent-text);
}

.confirm-ok.danger {
  border-color: var(--danger);
  background: var(--danger);
  color: #fff;
}
</style>
