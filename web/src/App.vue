<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterView } from 'vue-router'

import AppSidebar from '@/components/AppSidebar.vue'
import { useEventsStore } from '@/stores/events'
import { useSettingsStore } from '@/stores/settings'

const events = useEventsStore()
const settings = useSettingsStore()

onMounted(() => {
  events.connect()
  void settings.load()
})
</script>

<template>
  <div class="app-shell">
    <AppSidebar />
    <main class="app-main">
      <RouterView />
    </main>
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

.app-main {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.app-main > :deep(*) {
  flex: 1;
  min-width: 0;
  min-height: 0;
}
</style>
