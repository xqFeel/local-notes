<script setup lang="ts">
import { computed, ref } from 'vue'

import type { GlossaryFileView } from '@/stores/glossary'

import GlossaryTermCard from './GlossaryTermCard.vue'

const props = defineProps<{ file: GlossaryFileView }>()
const emit = defineEmits<{ remove: [] }>()

const open = ref(true)
const count = computed(() =>
  props.file.groups.reduce((total, group) => total + group.terms.length, 0),
)
</script>

<template>
  <article class="file-card">
    <header class="file-head">
      <button
        type="button"
        class="file-toggle"
        :aria-expanded="open"
        :title="file.path"
        @click="open = !open"
      >
        <svg
          class="file-chevron"
          :class="{ open }"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="m5 6 3 3 3-3"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span class="file-name">{{ file.name }}</span>
        <span class="file-count" :title="`${count} 个术语`">{{ count }}</span>
      </button>
      <button
        type="button"
        class="file-remove"
        aria-label="移除文件"
        title="移除文件"
        @click.stop="emit('remove')"
      >
        ×
      </button>
    </header>

    <div v-show="open" class="file-body">
      <div v-for="group in file.groups" :key="group.type" class="type-group">
        <div class="type-name">{{ group.type }}</div>
        <ul class="term-list">
          <GlossaryTermCard
            v-for="term in group.terms"
            :key="term.key"
            :term="term"
          />
        </ul>
      </div>
    </div>
  </article>
</template>

<style scoped>
.file-card {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding: 0.55rem;
  border: 1px solid var(--border);
  border-radius: 0.65rem;
  background: var(--surface);
}

.file-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.file-toggle {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  gap: 0.3rem;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.file-toggle:hover .file-name {
  color: var(--accent);
}

.file-chevron {
  flex: none;
  width: 0.7rem;
  height: 0.7rem;
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
}

.file-chevron.open {
  transform: rotate(0deg);
}

.file-body {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.file-name {
  overflow: hidden;
  color: var(--text);
  font-size: 0.8rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-count {
  flex: none;
  color: var(--text-faint);
  font-size: 0.625rem;
}

.file-remove {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.25rem;
  height: 1.25rem;
  padding: 0;
  border: none;
  border-radius: 0.25rem;
  background: transparent;
  color: var(--text-faint);
  font-size: 0.9rem;
  line-height: 1;
}

.file-remove:hover {
  background: var(--surface-hover);
  color: var(--danger);
}

.type-group {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.type-name {
  color: var(--text-muted);
  font-size: 0.65rem;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.term-list {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
