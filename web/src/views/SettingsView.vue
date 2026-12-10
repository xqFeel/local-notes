<script setup lang="ts">
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()
</script>

<template>
  <section class="page">
    <div class="content">
      <h1>设置</h1>
      <dl class="settings-list">
        <dt>Vault</dt>
        <dd>{{ settings.vaultPath || '未配置' }}</dd>
        <dt>主题</dt>
        <dd>{{ settings.theme }}</dd>
        <dt>编辑器</dt>
        <dd>BlockSuite（AFFiNE 同源块编辑器）</dd>
      </dl>
      <p class="placeholder">
        Vault 切换、自定义主题管理、索引重建与进度将在后续里程碑接入。
      </p>
    </div>
  </section>
</template>
