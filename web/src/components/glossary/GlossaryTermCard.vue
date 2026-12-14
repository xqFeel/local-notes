<script setup lang="ts">
import type { GlossaryFileTerm } from '@/stores/glossary'

const props = defineProps<{ term: GlossaryFileTerm }>()

function onDragStart(event: DragEvent) {
  if (!event.dataTransfer) return
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData('application/x-custom-notes-term', props.term.key)
  event.dataTransfer.setData('text/plain', props.term.term)
}
</script>

<template>
  <li class="term-card" draggable="true" @dragstart="onDragStart">
    {{ term.term }}
  </li>
</template>

<style scoped>
.term-card {
  padding: 0.4rem 0.55rem;
  border: 1px solid var(--border);
  border-radius: 0.45rem;
  background: var(--bg-elevated);
  color: var(--text);
  font-size: 0.75rem;
  line-height: 1.4;
  cursor: grab;
  overflow-wrap: anywhere;
}

.term-card:hover {
  border-color: var(--border-strong);
}

.term-card:active {
  cursor: grabbing;
}
</style>
