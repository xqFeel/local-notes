<script setup lang="ts">
import { computed } from 'vue'

import type { GlossaryFileView } from '@/stores/glossary'

import GlossaryTermCard from './GlossaryTermCard.vue'

const props = defineProps<{ file: GlossaryFileView }>()
const emit = defineEmits<{ remove: [] }>()

const count = computed(() =>
  props.file.groups.reduce((total, group) => total + group.terms.length, 0),
)
</script>

<template>
  <article class="file-card">
    <header class="file-head">
      <div class="file-title">
        <span class="file-name" :title="file.path">{{ file.name }}</span>
        <span class="file-count">{{ count }} 个术语</span>
      </div>
      <button
        type="button"
        class="file-remove"
        aria-label="移除文件"
        title="移除文件"
        @click="emit('remove')"
      >
        ×
      </button>
    </header>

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

.file-title {
  display: flex;
  align-items: baseline;
  gap: 0.4rem;
  min-width: 0;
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
