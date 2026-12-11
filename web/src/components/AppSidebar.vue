<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import BrandLogo from './BrandLogo.vue'
import FileTree from './FileTree.vue'
import CommandPalette from './CommandPalette.vue'
import { rememberRecentDoc } from '@/utils/recent'

const route = useRoute()
const router = useRouter()
const paletteOpen = ref(false)
const emit = defineEmits<{ collapse: [] }>()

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
        <button class="brand-link" type="button" title="返回工作台" @click="router.push('/doc')">
          <span class="brand-mark" aria-hidden="true">
            <BrandLogo :size="30" />
          </span>
          <span class="brand-name">知笺</span>
        </button>
        <button
          class="sidebar-collapse"
          type="button"
          aria-label="收起目录"
          title="收起目录"
          @click="emit('collapse')"
        >
          ‹
        </button>
      </div>

      <div class="quick-search-row">
        <button class="quick-search" type="button" @click="openPalette">
          <span class="quick-search-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <circle cx="11" cy="11" r="6.5" stroke="currentColor" stroke-width="1.7" />
              <path
                d="m16 16 4 4"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
              />
            </svg>
          </span>
          <span class="quick-search-label">快速搜索</span>
          <kbd>Ctrl K</kbd>
        </button>
        <button class="quick-more" type="button" aria-label="更多操作" title="更多操作">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="6" cy="12" r="1.5" />
            <circle cx="12" cy="12" r="1.5" />
            <circle cx="18" cy="12" r="1.5" />
          </svg>
        </button>
      </div>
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
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  background: var(--surface);
}

.sidebar-top {
  flex: none;
  padding: 0 0.75rem 0.5rem 0.75rem ;
}

.brand-row {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  width: 100%;
  height: 2.75rem;
  padding: 0 0.25rem;
}

.brand-link {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  text-align: left;
  cursor: pointer;
}

.brand-link:hover {
  color: var(--accent);
}

.sidebar-collapse {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  padding: 0;
  border: 0;
  border-radius: 0.35rem;
  background: transparent;
  color: var(--text-faint);
  font-size: 1.15rem;
  line-height: 1;
  cursor: pointer;
}

.sidebar-collapse:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.brand-mark {
  display: inline-flex;
  width: 1.875rem;
  height: 1.875rem;
  align-items: center;
  justify-content: center;
  color: var(--accent);
}

.brand-name {
  overflow: hidden;
  font-size: 1rem;
  font-weight: 650;
  letter-spacing: 0.08em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quick-search-row {
  display: flex;
  align-items: stretch;
  gap: 0.375rem;
  width: 100%;
  height: 2.125rem;
  margin-top: 0.375rem;
}

.quick-search {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 0.375rem;
  min-width: 0;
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
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1rem;
  height: 1rem;
}

.quick-search-icon svg {
  width: 1rem;
  height: 1rem;
}

.quick-search-label {
  display: flex;
  flex: 1;
  align-items: center;
  min-width: 0;
  overflow: hidden;
  font-size: 0.8125rem;
  line-height: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

kbd {
  display: inline-flex;
  align-items: center;
  align-self: center;
  padding: 0.0625rem 0.25rem;
  border: 1px solid var(--border);
  border-radius: 0.25rem;
  background: var(--surface);
  color: var(--text-faint);
  font-family: inherit;
  font-size: 0.625rem;
  line-height: 1.2;
}

.quick-more {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 2.125rem;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--bg);
  color: var(--text-muted);
}

.quick-more:hover {
  border-color: var(--border-strong);
  background: var(--surface-hover);
  color: var(--text);
}

.quick-more svg {
  width: 1rem;
  height: 1rem;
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
