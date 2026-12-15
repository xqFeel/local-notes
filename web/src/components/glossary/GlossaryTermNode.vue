<script setup lang="ts">
import { Handle, Position, useVueFlow } from '@vue-flow/core'
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'

import { glossaryConfig } from '@/editor/glossary/config'
import { useGlossaryStore } from '@/stores/glossary'

import GlossaryTermInfo from './GlossaryTermInfo.vue'

const props = defineProps<{
  id: string
  data: { key: string; term: string; sourcePath: string }
  selected?: boolean
}>()

const store = useGlossaryStore()
const { getNodes, updateNodeInternals } = useVueFlow()
const expanded = ref(false)
let shiftedNodes: Array<{ id: string; dx: number }> = []

function nodeHeight(node: { dimensions?: { height?: number } }) {
  return node.dimensions?.height || 44
}

function restoreRoom() {
  for (const shift of shiftedNodes) {
    const node = store.nodes.find((item) => item.id === shift.id)
    if (!node) continue
    node.position = { ...node.position, x: node.position.x - shift.dx }
  }
  shiftedNodes = []
}

function makeRoom() {
  const self = getNodes.value.find((node) => node.id === props.id)
  if (!self) return
  const selfX = self.position.x
  const selfY = self.position.y
  const selfH = nodeHeight(self)
  const rightEdge = selfX + glossaryConfig.nodeWidth
  const nextNodes = getNodes.value
    .filter((node) => node.id !== props.id && node.position.x > selfX + 1)
    .filter((node) => {
      const height = nodeHeight(node)
      return node.position.y < selfY + selfH && node.position.y + height > selfY
    })
    .sort((left, right) => left.position.x - right.position.x)

  if (!nextNodes.length) return
  const nearest = nextNodes[0]
  const gap = nearest.position.x - rightEdge
  const extra = glossaryConfig.nodeExpandedWidth - glossaryConfig.nodeWidth
  const dx = Math.max(0, extra + glossaryConfig.nodeGap - gap)
  if (dx <= 0) return

  const targets = new Set(nextNodes.map((node) => node.id))
  for (const node of store.nodes) {
    if (!targets.has(node.id)) continue
    node.position = { ...node.position, x: node.position.x + dx }
  }
  shiftedNodes = nextNodes.map((node) => ({ id: node.id, dx }))
}

const description = computed(() => {
  if (store.version < 0) return ''
  return store.getTerm(props.data.key)?.description ?? ''
})

async function toggle() {
  if (expanded.value) {
    expanded.value = false
    restoreRoom()
    await nextTick()
    updateNodeInternals([props.id])
    return
  }

  expanded.value = true
  makeRoom()
  await nextTick()
  updateNodeInternals([props.id])
}

onBeforeUnmount(restoreRoom)

function syncNodeSize() {
  updateNodeInternals([props.id])
}

function onWheel(event: WheelEvent) {
  if (!expanded.value) return
  // Keep Vue Flow from zooming when the pointer is over an expanded card.
  // The description keeps its native wheel behavior for its scroll area.
  event.stopPropagation()
}
</script>

<template>
  <div
    class="term-node"
    :class="{ selected, expanded }"
    :style="{
      '--term-width': `${glossaryConfig.nodeWidth}px`,
      '--term-width-expanded': `${glossaryConfig.nodeExpandedWidth}px`,
    }"
    @wheel="onWheel"
  >
    <Handle type="target" :position="Position.Left" />
    <div class="node-head">
      <span class="term-text" :title="data.term">{{ data.term }}</span>
      <button
        type="button"
        class="expand-button"
        :class="{ open: expanded }"
        :aria-label="expanded ? '收起说明' : '展开说明'"
        :title="expanded ? '收起说明' : '展开说明'"
        @pointerdown.stop
        @click.stop="toggle"
      >
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="m4.5 6.5 3.5 3.5 3.5-3.5"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>

    <Transition
      name="node-expand"
      @after-enter="syncNodeSize"
      @after-leave="syncNodeSize"
    >
      <div v-if="expanded" class="node-info">
        <GlossaryTermInfo :description="description" />
      </div>
    </Transition>

    <Handle type="source" :position="Position.Right" />
  </div>
</template>

<style scoped>
.term-node {
  position: relative;
  width: var(--term-width, 190px);
  padding: 0.55rem 0.65rem;
  border: 1px solid var(--border-strong);
  border-radius: 0.55rem;
  background: var(--bg-elevated);
  box-shadow: 0 2px 10px rgb(0 0 0 / 8%);
  transform: translate(var(--snap-dx, 0px), var(--snap-dy, 0px));
  transition: width 0.22s ease;
}

.term-node.expanded {
  width: var(--term-width-expanded, 320px);
}

.term-node.selected {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 7%, var(--bg-elevated));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 30%, transparent);
}

.node-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.4rem;
}

.term-text {
  min-width: 0;
  color: var(--text);
  font-size: 0.78rem;
  font-weight: 600;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.expand-button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.25rem;
  height: 1.25rem;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 0.3rem;
  background: var(--surface);
  color: var(--text-muted);
  cursor: pointer;
}

.expand-button svg {
  width: 0.85rem;
  height: 0.85rem;
  transition: transform 0.15s ease;
}

.expand-button.open svg {
  transform: rotate(180deg);
}

.expand-button:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.node-info {
  margin-top: 0.5rem;
  padding-top: 0.45rem;
  border-top: 1px solid var(--border);
}

.node-expand-enter-active,
.node-expand-leave-active {
  overflow: hidden;
  transition:
    max-height 0.22s ease,
    opacity 0.16s ease,
    margin-top 0.22s ease,
    padding-top 0.22s ease;
}

.node-expand-enter-from,
.node-expand-leave-to {
  max-height: 0;
  margin-top: 0;
  padding-top: 0;
  border-top-color: transparent;
  opacity: 0;
}

.node-expand-enter-to,
.node-expand-leave-from {
  max-height: 360px;
  opacity: 1;
}

.term-node :deep(.vue-flow__handle) {
  width: 8px;
  height: 8px;
  border: 1px solid var(--bg);
  background: var(--accent);
}
</style>
