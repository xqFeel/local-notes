<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import FileTree from './FileTree.vue'
import CommandPalette from './CommandPalette.vue'
import { rememberRecentDoc } from '@/utils/recent'

const route = useRoute()
const router = useRouter()
const paletteOpen = ref(false)

const currentPath = computed(() => {
  const match = route.params.pathMatch
  return Array.isArray(match) ? match.join('/') : (match ?? '')
})

function openPalette() {
  paletteOpen.value = true
}

watch(
  () => [route.name, currentPath.value],
  () => {
    if (route.name === 'document' && currentPath.value) {
      rememberRecentDoc(currentPath.value)
    }
  },
  { immediate: true },
)

</script>

<template>
  <aside class="app-sidebar">
    <div class="sidebar-top">
      <div class="brand-row">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <path
              d="M6 3.75h8.25L18 7.5v12.75H6V3.75Z"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
            <path d="M14 3.75V7.5h4" stroke="currentColor" stroke-width="1.5" />
            <path d="M9 11h6M9 14h6M9 17h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
          </svg>
        </span>
        <span class="brand-name">custom-notes</span>
      </div>

      <button class="quick-search" type="button" @click="openPalette">
        <span class="quick-search-icon" aria-hidden="true">⌕</span>
        <span class="quick-search-label">快速搜索</span>
        <kbd>Ctrl K</kbd>
      </button>
    </div>

    <div class="sidebar-tree">
      <FileTree />
    </div>

    <div class="sidebar-bottom">
      <button
        class="settings-button"
        type="button"
        :class="{ active: route.name === 'settings' }"
        @click="router.push('/settings')"
      >
        <span class="settings-icon" aria-hidden="true">⚙</span>
        设置
      </button>
    </div>

    <CommandPalette v-model:open="paletteOpen" />
  </aside>
</template>

<style scoped>
.app-sidebar {
  display: flex;
  flex: 0 0 clamp(240px, 22vw, 320px);
  flex-direction: column;
  min-width: 220px;
  height: 100%;
  border-right: 1px solid var(--border);
  background: var(--surface);
}

.sidebar-top {
  flex: none;
  padding: 0.75rem 0.75rem 0.5rem;
}

.brand-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  height: 2.75rem;
  padding: 0 0.25rem;
}

.brand-mark {
  display: inline-flex;
  width: 1.5rem;
  height: 1.5rem;
  color: var(--accent);
}

.brand-mark svg {
  width: 100%;
  height: 100%;
}

.brand-name {
  overflow: hidden;
  font-weight: 600;
  letter-spacing: 0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quick-search {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  width: 100%;
  height: 2.125rem;
  margin-top: 0.375rem;
  padding: 0 0.625rem;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--bg);
  color: var(--text-muted);
  text-align: left;
}

.quick-search:hover {
  border-color: var(--border-strong);
  background: var(--bg);
}

.quick-search-icon {
  font-size: 1.125rem;
  line-height: 1;
}

.quick-search-label {
  flex: 1;
  font-size: 0.8125rem;
}

kbd {
  padding: 0.0625rem 0.25rem;
  border: 1px solid var(--border);
  border-radius: 0.25rem;
  background: var(--surface);
  color: var(--text-faint);
  font-family: inherit;
  font-size: 0.625rem;
}

.sidebar-tree {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0.25rem 0.5rem;
}

.sidebar-bottom {
  flex: none;
  padding: 0.5rem 0.75rem 0.75rem;
  border-top: 1px solid var(--border);
}

.settings-button {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.5rem 0.625rem;
  border: none;
  border-radius: 0.5rem;
  background: transparent;
  color: var(--text-muted);
  font-size: 0.8125rem;
  text-align: left;
}

.settings-button:hover,
.settings-button.active {
  background: var(--surface-hover);
  color: var(--text);
}

.settings-icon {
  font-size: 1rem;
}
</style>
