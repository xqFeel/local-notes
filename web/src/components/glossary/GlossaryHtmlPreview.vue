<script lang="ts">
let sequence = 0
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { glossaryConfig } from '@/editor/glossary/config'

const props = defineProps<{ code: string }>()

const id = `glossary-html-${++sequence}`
const frame = ref<HTMLIFrameElement | null>(null)

function onMessage(event: MessageEvent) {
  const data = event.data as
    | { type?: string; id?: string; height?: number }
    | null
  if (
    !data ||
    data.type !== 'custom-notes:glossary-html-height' ||
    data.id !== id
  ) {
    return
  }
  const height = Math.ceil(Number(data.height))
  if (!Number.isFinite(height) || height <= 0 || !frame.value) return
  frame.value.style.height = `${Math.min(
    Math.max(height, 80),
    glossaryConfig.maxDescriptionHeight,
  )}px`
}

const documentHtml = computed(() => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    width: 100%;
    margin: 0;
    padding: 0;
    overflow: hidden;
  }
  body {
    display: flex;
    min-height: 100vh;
    align-items: center;
    justify-content: center;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  .preview-stage {
    display: flex;
    width: 100%;
    min-height: 120px;
    align-items: center;
    justify-content: center;
  }
  .preview-stage > * { max-width: 100%; }
</style>
<script>
  (() => {
    const id = '${id}';
    const send = () => {
      const height = Math.max(
        1,
        document.documentElement.scrollHeight,
        document.body ? document.body.scrollHeight : 0,
        document.body ? document.body.offsetHeight : 0,
      );
      parent.postMessage(
        { type: 'custom-notes:glossary-html-height', id, height },
        '*',
      );
    };
    addEventListener('load', send);
    addEventListener('DOMContentLoaded', () => {
      send();
      if (typeof ResizeObserver !== 'undefined' && document.body) {
        new ResizeObserver(send).observe(document.body);
      }
      setTimeout(send, 100);
      setTimeout(send, 400);
    });
  })();
${'</scr' + 'ipt>'}
</head>
<body><div class="preview-stage">${props.code}</div></body>
</html>`)

onMounted(() => window.addEventListener('message', onMessage))
onBeforeUnmount(() => window.removeEventListener('message', onMessage))
</script>

<template>
  <iframe
    ref="frame"
    class="glossary-html-frame"
    sandbox="allow-scripts"
    referrerpolicy="no-referrer"
    :srcdoc="documentHtml"
    title="HTML preview"
  />
</template>

<style scoped>
.glossary-html-frame {
  display: block;
  width: 100%;
  height: 120px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #fff;
}
</style>
