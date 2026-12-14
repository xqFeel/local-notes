<script setup lang="ts">
import MarkdownIt from 'markdown-it'
import { computed } from 'vue'

import GlossaryHtmlPreview from './GlossaryHtmlPreview.vue'

const props = defineProps<{ description: string }>()

const md = new MarkdownIt({ html: false, linkify: true, breaks: true })

type Chunk = { kind: 'md'; content: string } | { kind: 'html'; content: string }

function splitChunks(source: string): Chunk[] {
  const lines = source.split(/\r?\n/)
  const chunks: Chunk[] = []
  let markdown: string[] = []

  const flushMarkdown = () => {
    const content = markdown.join('\n').trim()
    if (content) chunks.push({ kind: 'md', content })
    markdown = []
  }

  for (let index = 0; index < lines.length; index += 1) {
    const fence = /^\s*(```|~~~)\s*([^\s]*)/.exec(lines[index])
    if (!fence) {
      markdown.push(lines[index])
      continue
    }
    const marker = fence[1]
    const info = (fence[2] ?? '').toLowerCase()
    let end = index + 1
    while (end < lines.length) {
      const closing = /^\s*(```|~~~)\s*$/.exec(lines[end])
      if (closing && closing[1] === marker) break
      end += 1
    }
    if (info === 'html') {
      flushMarkdown()
      chunks.push({
        kind: 'html',
        content: lines.slice(index + 1, end).join('\n'),
      })
    } else {
      markdown.push(...lines.slice(index, Math.min(end + 1, lines.length)))
    }
    index = end
  }

  flushMarkdown()
  return chunks
}

const chunks = computed(() => splitChunks(props.description.trim()))
const hasContent = computed(() => chunks.value.length > 0)
</script>

<template>
  <div class="glossary-description">
    <p v-if="!hasContent" class="empty">暂无说明</p>
    <template v-for="(chunk, index) in chunks" :key="index">
      <GlossaryHtmlPreview v-if="chunk.kind === 'html'" :code="chunk.content" />
      <div v-else class="markdown" v-html="md.render(chunk.content)" />
    </template>
  </div>
</template>

<style scoped>
.glossary-description {
  max-height: 300px;
  overflow: auto;
  color: var(--text);
  font-size: 0.75rem;
  line-height: 1.65;
  padding:10px;
}

.empty {
  margin: 0;
  color: var(--text-faint);
}

.markdown :deep(p) {
  margin: 0 0 0.5rem;
}

.markdown :deep(p:last-child) {
  margin-bottom: 0;
}

.markdown :deep(ul),
.markdown :deep(ol) {
  margin: 0.3rem 0 0.5rem;
  padding-left: 1.2rem;
}

.markdown :deep(code) {
  padding: 0.05rem 0.25rem;
  border-radius: 0.25rem;
  background: var(--code-bg);
  color: var(--code-text);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}

.markdown :deep(pre) {
  margin: 0.5rem 0;
  padding: 0.55rem 0.65rem;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 0.45rem;
  background: var(--code-bg);
  color: var(--code-text);
  font-size: 0.7rem;
}

.markdown :deep(pre code) {
  padding: 0;
  background: transparent;
}

.markdown :deep(a) {
  color: var(--link);
}

.markdown :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.7rem;
}

.markdown :deep(th),
.markdown :deep(td) {
  padding: 0.25rem 0.35rem;
  border: 1px solid var(--border);
}
</style>
