<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterView } from 'vue-router'

import AppSidebar from '@/components/AppSidebar.vue'
import ConfirmHost from '@/components/ConfirmHost.vue'
import NoticeHost from '@/components/NoticeHost.vue'
import { useEventsStore } from '@/stores/events'
import { useSettingsStore } from '@/stores/settings'

const events = useEventsStore()
const settings = useSettingsStore()

const MIN_WIDTH = 200
const STORAGE_KEY = 'custom-notes:sidebar'

function defaultMaxWidth(): number {
  return Math.min(320, Math.max(240, Math.round(window.innerWidth * 0.22)))
}

interface SidebarState {
  width: number
  maxWidth: number
  collapsed: boolean
}

function readSidebarState(): SidebarState {
  const fallback: SidebarState = {
    width: defaultMaxWidth(),
    maxWidth: defaultMaxWidth(),
    collapsed: false,
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<SidebarState>
    const maxWidth = Math.max(
      MIN_WIDTH,
      Number(parsed.maxWidth) || fallback.maxWidth,
    )
    const width = parsed.collapsed
      ? 0
      : Math.min(maxWidth, Math.max(MIN_WIDTH, Number(parsed.width) || maxWidth))
    return { width, maxWidth, collapsed: Boolean(parsed.collapsed) }
  } catch {
    return fallback
  }
}

const initial = readSidebarState()
const maxWidth = ref(initial.maxWidth)
const width = ref(initial.width)
const lastExpandedWidth = ref(initial.width || initial.maxWidth)
const collapsed = computed(() => width.value === 0)
let stopResize: (() => void) | null = null

function saveState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        width: width.value || lastExpandedWidth.value,
        maxWidth: maxWidth.value,
        collapsed: collapsed.value,
      }),
    )
  } catch {
    // Ignore storage failures in restricted browsers.
  }
}

function setWidth(next: number) {
  width.value = Math.min(maxWidth.value, Math.max(MIN_WIDTH, next))
  lastExpandedWidth.value = width.value
}

function collapseSidebar() {
  lastExpandedWidth.value = width.value || lastExpandedWidth.value
  width.value = 0
  saveState()
}

function expandSidebar() {
  setWidth(lastExpandedWidth.value || maxWidth.value)
  saveState()
}

function startResize(event: PointerEvent) {
  if (event.button !== 0) return
  event.preventDefault()
  const startX = event.clientX
  const startWidth = width.value || lastExpandedWidth.value
  const move = (moveEvent: PointerEvent) => {
    setWidth(startWidth + moveEvent.clientX - startX)
  }
  const stop = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    stopResize = null
    saveState()
  }
  stopResize?.()
  stopResize = stop
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
}

function resetSidebarWidth() {
  maxWidth.value = defaultMaxWidth()
  setWidth(maxWidth.value)
  saveState()
}

onMounted(() => {
  events.connect()
  void settings.load()
})

onBeforeUnmount(() => {
  stopResize?.()
})
</script>

<template>
  <div class="app-shell">
    <div
      v-if="!collapsed"
      class="sidebar-slot"
      :style="{ width: `${width}px` }"
    >
      <AppSidebar @collapse="collapseSidebar" />
    </div>

    <div
      v-if="!collapsed"
      class="sidebar-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="调整目录宽度"
      @pointerdown="startResize"
      @dblclick="resetSidebarWidth"
    />

    <main class="app-main">
      <button
        v-if="collapsed"
        class="sidebar-expand"
        type="button"
        aria-label="展开目录"
        title="展开目录"
        @click="expandSidebar"
      >
        ›
      </button>
      <div class="app-content">
        <RouterView />
      </div>
    </main>

    <NoticeHost />
    <ConfirmHost />
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.sidebar-slot {
  flex: none;
  height: 100%;
  min-width: 0;
  overflow: hidden;
}

.sidebar-resizer {
  position: relative;
  flex: none;
  width: 5px;
  margin-left: -2px;
  background: transparent;
  cursor: col-resize;
  z-index: 10;
}

.sidebar-resizer::after {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 2px;
  width: 1px;
  background: var(--border);
  content: '';
}

.sidebar-resizer:hover::after,
.sidebar-resizer:active::after {
  background: var(--accent);
}

.app-main {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.app-content {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.app-content > :deep(*) {
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.sidebar-expand {
  position: absolute;
  top: 0.55rem;
  left: 0;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.35rem;
  height: 1.9rem;
  padding: 0;
  border: 1px solid var(--border);
  border-left: 0;
  border-radius: 0 0.45rem 0.45rem 0;
  background: var(--surface);
  color: var(--text-muted);
  font-size: 1.1rem;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 2px 8px rgb(0 0 0 / 8%);
}

.sidebar-expand:hover {
  background: var(--surface-hover);
  color: var(--text);
}
</style>
