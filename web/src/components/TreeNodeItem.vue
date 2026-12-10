<script setup lang="ts">
import { ref } from 'vue'

import type { TreeNode } from '@/stores/tree'

defineOptions({ name: 'TreeNodeItem' })

const props = defineProps<{
  node: TreeNode
  selected: string
}>()

const emit = defineEmits<{
  select: [node: TreeNode]
}>()

const open = ref(
  props.node.type === 'dir' && props.node.path.split('/').length <= 1,
)

function activate() {
  if (props.node.type === 'dir') {
    open.value = !open.value
    return
  }
  emit('select', props.node)
}
</script>

<template>
  <li class="tree-item">
    <div
      class="tree-row"
      :class="{
        selected: node.type === 'file' && node.path === selected,
        muted: node.type === 'file' && node.is_markdown === false,
      }"
      @click="activate"
    >
      <span class="tree-caret">{{ node.type === 'dir' ? (open ? '▾' : '▸') : '' }}</span>
      <span class="tree-label">{{ node.name }}</span>
    </div>
    <ul v-if="node.type === 'dir' && open && node.children?.length" class="tree-children">
      <TreeNodeItem
        v-for="child in node.children"
        :key="child.path"
        :node="child"
        :selected="selected"
        @select="emit('select', $event)"
      />
    </ul>
  </li>
</template>

<style scoped>
.tree-item {
  list-style: none;
}

.tree-row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.125rem 0.375rem;
  border-radius: 0.25rem;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  overflow: hidden;
}

.tree-row:hover {
  background: var(--surface-hover);
}

.tree-row.selected {
  background: var(--surface-hover);
  color: var(--accent);
}

.tree-row.muted {
  color: var(--text-faint);
}

.tree-caret {
  display: inline-block;
  width: 1em;
  flex: none;
  color: var(--text-faint);
}

.tree-label {
  overflow: hidden;
  text-overflow: ellipsis;
}

.tree-children {
  margin: 0;
  padding-left: 1em;
}
</style>
