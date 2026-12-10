<script setup lang="ts">
import { Dropdown } from 'floating-vue'

import type { OutlineItem } from '@/editor/blocksuite/outline'

defineProps<{
  items: OutlineItem[]
  activeId: string
}>()

const emit = defineEmits<{ select: [item: OutlineItem] }>()
</script>

<template>
  <aside v-if="items.length" class="doc-outline" aria-label="文档目录">
    <div class="outline-list">
      <Dropdown
        v-for="item in items"
        :key="item.id"
        placement="left-start"
        :distance="10"
        :delay="{ show: 120, hide: 80 }"
        :triggers="['hover']"
        popper-class="outline-popper"
      >
        <button
          type="button"
          class="outline-tick"
          :class="[`level-${item.level}`, { active: item.id === activeId }]"
          :title="item.title"
          @click="emit('select', item)"
        />
        <template #popper>
          <div class="outline-card">
            <span class="outline-card-level">H{{ item.level }}</span>
            <strong>{{ item.title }}</strong>
            <p v-if="item.summary">{{ item.summary }}</p>
          </div>
        </template>
      </Dropdown>
    </div>
  </aside>
</template>

<style scoped>
.doc-outline {
  position: absolute;
  top: 50%;
  right: calc(clamp(16px, 2vw, 24px) + 15px);
  z-index: 5;
  display: flex;
  width: clamp(24px, 2vw, 30px);
  justify-content: flex-end;
  pointer-events: none;
  transform: translateY(-50%);
}

.outline-list {
  display: flex;
  max-height: calc(100vh - 12rem);
  flex-direction: column;
  align-items: flex-end;
  justify-content: center;
  gap: 0.25rem;
  overflow: auto;
  padding: 0;
  pointer-events: auto;
  scrollbar-width: none;
}

.outline-list::-webkit-scrollbar {
  display: none;
}

.outline-tick {
  position: relative;
  display: block;
  width: clamp(24px, 2vw, 30px);
  height: 1rem;
  padding: 0;
  border: none;
  background: transparent;
}

.outline-tick::after {
  position: absolute;
  top: 50%;
  right: 0;
  width: var(--tick-width, 1rem);
  height: 3px;
  border-radius: 999px;
  background: var(--border-strong);
  content: '';
  opacity: 0.75;
  transform: translateY(-50%);
  transition:
    width 160ms ease,
    transform 160ms ease,
    opacity 160ms ease,
    background 160ms ease;
}

.outline-tick:hover::after,
.outline-tick.active::after {
  background: linear-gradient(90deg, transparent, var(--accent));
  opacity: 1;
}

.outline-tick.active::after {
  width: 1.5rem;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 20%, transparent);
}

.level-1 {
  --tick-width: 1.25rem;
}

.level-2 {
  --tick-width: 1.05rem;
}

.level-3 {
  --tick-width: 0.85rem;
}

.level-4,
.level-5,
.level-6 {
  --tick-width: 0.65rem;
}

.outline-tick:hover::after {
  width: 1.5rem;
  transform: translateY(-50%) translateX(-0.125rem);
}

/* Neighbouring ticks lift slightly to make the hover feel like a wave. */
.doc-outline :deep(.outline-list > *:hover + *) .outline-tick::after,
.doc-outline :deep(.outline-list > *:has(+ *:hover)) .outline-tick::after {
  transform: translateY(-50%) translateX(-0.125rem);
  opacity: 0.9;
}
</style>

<style>
.outline-popper .v-popper__inner {
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--bg-elevated);
  box-shadow: 0 12px 34px rgb(0 0 0 / 18%);
}

.outline-card {
  width: 16rem;
  padding: 0.625rem 0.75rem;
}

.outline-card-level {
  display: inline-block;
  margin-bottom: 0.25rem;
  color: var(--text-faint);
  font-size: 0.625rem;
}

.outline-card strong {
  display: block;
  color: var(--text);
  font-size: 0.8125rem;
}

.outline-card p {
  margin: 0.375rem 0 0;
  color: var(--text-muted);
  font-size: 0.75rem;
  line-height: 1.5;
}
</style>
