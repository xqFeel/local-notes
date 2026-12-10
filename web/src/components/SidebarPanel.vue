<script setup lang="ts">
import { ref } from 'vue'

import FileTree from './FileTree.vue'
import LinksPanel from './LinksPanel.vue'
import SearchPanel from './SearchPanel.vue'
import TagPanel from './TagPanel.vue'

type Tab = 'files' | 'search' | 'tags' | 'links'

defineProps<{
  path?: string
  blockKey?: string
}>()

const tab = ref<Tab>('files')
</script>

<template>
  <div class="sidebar-panel">
    <div class="sidebar-tabs" role="tablist">
      <button
        role="tab"
        :aria-selected="tab === 'files'"
        :class="{ active: tab === 'files' }"
        @click="tab = 'files'"
      >
        文件
      </button>
      <button
        role="tab"
        :aria-selected="tab === 'search'"
        :class="{ active: tab === 'search' }"
        @click="tab = 'search'"
      >
        搜索
      </button>
      <button
        role="tab"
        :aria-selected="tab === 'tags'"
        :class="{ active: tab === 'tags' }"
        @click="tab = 'tags'"
      >
        标签
      </button>
      <button
        role="tab"
        :aria-selected="tab === 'links'"
        :class="{ active: tab === 'links' }"
        @click="tab = 'links'"
      >
        链接
      </button>
    </div>

    <div class="sidebar-body">
      <FileTree v-if="tab === 'files'" />
      <SearchPanel v-else-if="tab === 'search'" />
      <TagPanel v-else-if="tab === 'tags'" />
      <LinksPanel v-else :path="path" :block-key="blockKey" />
    </div>
  </div>
</template>

<style scoped>
.sidebar-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.sidebar-tabs {
  display: flex;
  gap: 0.25rem;
  margin-bottom: 0.5rem;
  flex: none;
}

.sidebar-tabs button {
  flex: 1;
  padding: 0.2rem 0.375rem;
  border: none;
  background: none;
  color: var(--text-muted);
  font-size: 0.75rem;
  border-radius: 0.25rem;
}

.sidebar-tabs button:hover {
  background: var(--surface-hover);
}

.sidebar-tabs button.active {
  background: var(--surface-hover);
  color: var(--accent);
  font-weight: 600;
}

.sidebar-body {
  flex: 1;
  min-height: 0;
}
</style>
