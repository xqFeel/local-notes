<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'

import type { OutlineItem } from '@/editor/blocksuite/outline'

const props = defineProps<{
  items: OutlineItem[]
  activeId: string
}>()

const emit = defineEmits<{ select: [item: OutlineItem] }>()

const asideRef = ref<HTMLElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const hovered = ref<OutlineItem | null>(null)
const cardTop = ref(0)

function showCard(item: OutlineItem, event: Event) {
  const aside = asideRef.value
  const target = event.currentTarget
  if (!aside || !(target instanceof HTMLElement)) return
  const asideRect = aside.getBoundingClientRect()
  const targetRect = target.getBoundingClientRect()
  cardTop.value = targetRect.top - asideRect.top + targetRect.height / 2
  hovered.value = item
}

function hideCard() {
  hovered.value = null
}

watch(
  () => props.activeId,
  async () => {
    await nextTick()
    const list = listRef.value
    const active = list?.querySelector<HTMLElement>('.outline-tick.active')
    if (!list || !active) return
    const listRect = list.getBoundingClientRect()
    const activeRect = active.getBoundingClientRect()
    const pad = 12
    if (activeRect.top < listRect.top + pad) {
      list.scrollTop -= listRect.top + pad - activeRect.top
    } else if (activeRect.bottom > listRect.bottom - pad) {
      list.scrollTop += activeRect.bottom - (listRect.bottom - pad)
    }
  },
  { flush: 'post', immediate: true },
)
</script>

<template>
  <aside
    v-if="items.length"
    ref="asideRef"
    class="doc-outline"
    aria-label="文档目录"
  >
    <div ref="listRef" class="outline-list">
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        class="outline-tick"
        :class="[`level-${item.level}`, { active: item.id === activeId }]"
        :title="item.title"
        :aria-label="item.title"
        :aria-current="item.id === activeId ? 'location' : undefined"
        @click="emit('select', item)"
        @pointerenter="showCard(item, $event)"
        @pointerleave="hideCard"
        @focus="showCard(item, $event)"
        @blur="hideCard"
      />
    </div>

    <div
      v-if="hovered"
      class="outline-card"
      :style="{ top: `${cardTop}px` }"
      role="tooltip"
    >
      <span class="outline-card-level">H{{ hovered.level }}</span>
      <strong>{{ hovered.title }}</strong>
      <p v-if="hovered.summary">{{ hovered.summary }}</p>
    </div>
  </aside>
</template>

<style scoped>
.doc-outline {
  position: absolute;
  top: 50%;
  right: calc(clamp(16px, 2vw, 24px) + 10px);
  z-index: 5;
  display: flex;
  width: 50px;
  justify-content: flex-end;
  pointer-events: none;
  transform: translateY(-50%);
}

.outline-list {
  display: flex;
  max-height: calc(100vh - 12rem);
  flex-direction: column;
  align-items: flex-end;
  gap: 0.25rem;
  padding: 8px 0;
  overflow: auto;
  pointer-events: auto;
  scroll-padding-block: 12px;
  scrollbar-width: none;
}

.outline-list::-webkit-scrollbar {
  display: none;
}

.outline-tick {
  position: relative;
  display: block;
  flex: none;
  width: 50px;
  height: 1.125rem;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
}

.outline-tick::after {
  position: absolute;
  top: 50%;
  right: var(--tick-right, 0px);
  width: var(--tick-width, 1rem);
  height: 3px;
  border-radius: 999px;
  background: var(--border-strong);
  content: '';
  opacity: var(--tick-opacity, 0.75);
  transform: translateY(-50%);
  transition:
    width 160ms ease,
    transform 160ms ease,
    opacity 160ms ease,
    background 160ms ease,
    box-shadow 160ms ease;
}

.outline-tick:hover::after,
.outline-tick.active::after {
  background: linear-gradient(90deg, transparent, var(--accent));
  opacity: 1;
}

.outline-tick.active::after {
  right: var(--tick-right, 0px);
  width: var(--active-width, 2.5rem);
  height: 4px;
  background: linear-gradient(
    90deg,
    transparent,
    var(--accent) 30%,
    var(--accent)
  );
  box-shadow:
    0 0 0 1px color-mix(in srgb, var(--accent) 28%, transparent),
    0 0 10px color-mix(in srgb, var(--accent) 55%, transparent);
}

.outline-tick.active::before {
  position: absolute;
  top: 50%;
  right: calc(var(--tick-right, 0px) - 1px);
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 8px var(--accent);
  content: '';
  transform: translateY(-50%);
}

.outline-tick.level-1:not(:first-child) {
  margin-top: 6px;
}

.level-1 {
  --tick-width: 2.2rem;
  --active-width: 2.7rem;
  --tick-right: 0px;
  --hover-width: 2.4rem;
  --tick-opacity: 0.9;
}

.level-2 {
  --tick-width: 1.5rem;
  --active-width: 2rem;
  --tick-right: 0px;
  --hover-width: 1.8rem;
  --tick-opacity: 0.7;
}

.level-3 {
  --tick-width: 1rem;
  --active-width: 1.5rem;
  --tick-right: 0px;
  --hover-width: 1.3rem;
  --tick-opacity: 0.5;
}

.outline-tick:hover::after {
  width: var(--hover-width, 2.25rem);
  transform: translateY(-50%) translateX(-0.125rem);
}

/* Neighbouring ticks lift slightly to make the hover feel like a wave. */
.doc-outline .outline-list > *:hover + * .outline-tick::after,
.doc-outline .outline-list > *:has(+ *:hover) .outline-tick::after {
  transform: translateY(-50%) translateX(-0.125rem);
  opacity: 0.9;
}

.outline-card {
  position: absolute;
  right: calc(100% + 10px);
  width: 16rem;
  padding: 0.625rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--bg-elevated);
  box-shadow: 0 12px 34px rgb(0 0 0 / 18%);
  pointer-events: none;
  transform: translateY(-50%);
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
