<script setup lang="ts">
import { dismissNotice, noticeItems } from '@/composables/notice'
</script>

<template>
  <Teleport to="body">
    <div class="notice-stack" aria-live="polite">
      <TransitionGroup name="notice">
        <div
          v-for="item in noticeItems"
          :key="item.id"
          class="notice-item"
          :class="`notice-${item.kind}`"
          role="status"
          @click="dismissNotice(item.id)"
        >
          {{ item.message }}
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.notice-stack {
  position: fixed;
  top: 1rem;
  right: 1rem;
  z-index: 2200;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  width: min(360px, calc(100vw - 2rem));
  pointer-events: none;
}

.notice-item {
  padding: 0.65rem 0.85rem;
  border: 1px solid var(--border);
  border-left-width: 4px;
  border-radius: 0.5rem;
  background: var(--bg-elevated);
  color: var(--text);
  box-shadow: 0 10px 30px rgb(0 0 0 / 14%);
  font-size: 0.8125rem;
  line-height: 1.5;
  cursor: pointer;
  pointer-events: auto;
}

.notice-info {
  border-left-color: var(--accent);
}

.notice-success {
  border-left-color: var(--success);
}

.notice-error {
  border-left-color: var(--danger);
}

.notice-enter-active,
.notice-leave-active {
  transition:
    opacity 160ms ease,
    transform 160ms ease;
}

.notice-enter-from,
.notice-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
