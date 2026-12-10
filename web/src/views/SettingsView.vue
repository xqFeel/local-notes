<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

import { api } from '@/api/client'
import ThemeSwitcher from '@/components/ThemeSwitcher.vue'
import { useSettingsStore } from '@/stores/settings'

interface IndexStatus {
  state: string
  total: number
  processed: number
}

const settings = useSettingsStore()
const backend = ref<'checking' | 'ok' | 'error'>('checking')
const indexStatus = ref<IndexStatus>({ state: 'idle', total: 0, processed: 0 })

let timer: number | undefined

async function refresh() {
  try {
    await api.get<{ status: string }>('/health')
    backend.value = 'ok'
  } catch {
    backend.value = 'error'
  }
  try {
    indexStatus.value = await api.get<IndexStatus>('/index/status')
  } catch {
    // Keep the last known state; the backend badge covers connectivity.
  }
}

onMounted(() => {
  void refresh()
  timer = window.setInterval(refresh, 5000)
})

onBeforeUnmount(() => {
  window.clearInterval(timer)
})
</script>

<template>
  <section class="settings-page">
    <header class="settings-header">
      <h1>设置</h1>
    </header>
    <div class="settings-content">
      <dl class="settings-list">
        <dt>Vault</dt>
        <dd>{{ settings.vaultPath || '未配置' }}</dd>
        <dt>主题</dt>
        <dd class="theme-row">
          <ThemeSwitcher />
        </dd>
        <dt>编辑器</dt>
        <dd>BlockSuite（AFFiNE 同源块编辑器）</dd>
        <dt>后端</dt>
        <dd class="status-row">
          <span class="status-dot" :class="`status-${backend}`" />
          {{ backend === 'ok' ? '已连接' : backend === 'error' ? '未连接' : '检查中' }}
        </dd>
        <dt>索引</dt>
        <dd>
          {{ indexStatus.state === 'idle' ? '空闲' : indexStatus.state }}
          <span v-if="indexStatus.state !== 'idle'">
            {{ indexStatus.processed }}/{{ indexStatus.total }}
          </span>
        </dd>
      </dl>
      <p class="placeholder">
        Vault 切换、索引进度详情和更多设置后续再接入。
      </p>
    </div>
  </section>
</template>

<style scoped>
.settings-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: auto;
  background: var(--bg);
}

.settings-header {
  flex: none;
  padding: 0.75rem 1.25rem;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}

.settings-header h1 {
  margin: 0;
  font-size: 1rem;
}

.settings-content {
  width: min(720px, 100%);
  padding: 1.25rem;
}

.settings-list {
  display: grid;
  grid-template-columns: minmax(6rem, max-content) 1fr;
  gap: 0.75rem 1rem;
  margin: 0;
}

.settings-list dt {
  color: var(--text-muted);
}

.settings-list dd {
  margin: 0;
  word-break: break-all;
}

.theme-row {
  display: flex;
  align-items: center;
}

.status-row {
  display: flex;
  align-items: center;
  gap: 0.375rem;
}

.status-dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--text-faint);
}

.status-ok {
  background: var(--success);
}

.status-error {
  background: var(--danger);
}

.status-checking {
  background: var(--warning);
}
</style>
