<script setup lang="ts">
import { defineAsyncComponent, ref } from 'vue'

const GraphCanvas = defineAsyncComponent(() => import('@/components/GraphCanvas.vue'))

const tag = ref('')
const folder = ref('')
</script>

<template>
  <section class="graph-page">
    <div class="graph-page-toolbar">
      <h1>知识图谱</h1>
      <input v-model.trim="tag" placeholder="按标签筛选（可选）">
      <input v-model.trim="folder" placeholder="按目录筛选（可选）">
      <p class="graph-page-hint">
        单击节点打开文档，双击节点以其为中心重算局部图（文档页右侧默认显示局部图谱）。
      </p>
    </div>
    <GraphCanvas scope="global" :tag="tag || undefined" :folder="folder || undefined" />
  </section>
</template>

<style scoped>
.graph-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.graph-page-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.75rem;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  flex: none;
}

.graph-page-toolbar h1 {
  margin: 0;
  font-size: 1rem;
}

.graph-page-toolbar input {
  min-width: 8rem;
  max-width: 16rem;
  flex: 1 1 8rem;
  font-size: 0.8125rem;
}

.graph-page-hint {
  flex: 1 1 100%;
  margin: 0;
  color: var(--text-muted);
  font-size: 0.75rem;
}
</style>
