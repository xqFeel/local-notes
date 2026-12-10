<script setup lang="ts">
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()

function onChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  void settings.setTheme(value)
}
</script>

<template>
  <label class="theme-switcher">
    <span class="sr-only">主题</span>
    <select :value="settings.theme" aria-label="主题" @change="onChange">
      <option v-for="theme in settings.themes" :key="theme.id" :value="theme.id">
        {{ theme.name }}
      </option>
    </select>
  </label>
</template>
