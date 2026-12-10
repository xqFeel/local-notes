<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink, RouterView } from 'vue-router'

import { api } from '@/api/client'
import ThemeSwitcher from '@/components/ThemeSwitcher.vue'
import { useEventsStore } from '@/stores/events'
import { useSettingsStore } from '@/stores/settings'

type BackendState = 'checking' | 'ok' | 'error'

interface IndexStatus {
  state: string
  total: number
  processed: number
}

const settings = useSettingsStore()
const events = useEventsStore()
const backendState = ref<BackendState>('checking')
const indexStatus = ref<IndexStatus>({ state: 'idle', total: 0, processed: 0 })

let statusTimer: number | undefined

async function refreshIndexStatus() {
  try {
    indexStatus.value = await api.get<IndexStatus>('/index/status')
  } catch {
    // The backend status dot already reflects connectivity.
  }
}

onMounted(async () => {
  try {
    await api.get<{ status: string }>('/health')
    backendState.value = 'ok'
  } catch {
    backendState.value = 'error'
  }
  events.connect()
  void settings.load()
  void refreshIndexStatus()
  statusTimer = window.setInterval(refreshIndexStatus, 5000)
})

onBeforeUnmount(() => {
  window.clearInterval(statusTimer)
})
</script>

<template>
  <div class="app-shell">
    <header class="app-header">
      <div class="brand">custom-notes</div>
      <nav class="nav">
        <RouterLink to="/doc">文档</RouterLink>
        <RouterLink to="/graph">图谱</RouterLink>
        <RouterLink to="/settings">设置</RouterLink>
      </nav>
      <div class="header-right">
        <span
          class="status-dot"
          :class="`status-${backendState}`"
          :title="backendState === 'ok' ? '后端已连接' : '后端未连接'"
        />
        <span v-if="indexStatus.state !== 'idle'" class="index-status">
          {{ indexStatus.state === 'rebuilding' ? '重建索引' : '索引中' }}
          {{ indexStatus.processed }}/{{ indexStatus.total }}
        </span>
        <span class="vault" :title="settings.vaultPath">
          {{ settings.vaultPath || '未配置 Vault' }}
        </span>
        <ThemeSwitcher />
      </div>
    </header>
    <main class="app-main">
      <RouterView />
    </main>
  </div>
</template>
