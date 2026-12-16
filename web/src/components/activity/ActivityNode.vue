<script setup lang="ts">
import { Handle, Position } from '@vue-flow/core'
import { computed, nextTick, ref } from 'vue'

import {
  activityNodeSize,
  defaultActivityShape,
  useActivityStore,
  type ActivityNode,
  type ActivityShape,
} from '@/stores/activity'

const props = defineProps<{
  data: ActivityNode
  selected?: boolean
}>()

const store = useActivityStore()
const expanded = ref(false)
const editing = ref(false)
const draft = ref('')
const inputEl = ref<HTMLInputElement | null>(null)
const current = computed(
  () => store.nodes.find((node) => node.id === props.data.id) ?? props.data,
)
const isDecision = computed(() => current.value.kind === 'decision')
const shape = computed<ActivityShape>(
  () => current.value.shape ?? defaultActivityShape(current.value.kind),
)
const size = computed(() =>
  activityNodeSize({ kind: current.value.kind, shape: shape.value }),
)
const hasDetails = computed(() => {
  const details = current.value.details
  return Boolean(details && Object.keys(details).length)
})

function onWheel(event: WheelEvent) {
  if (!expanded.value) return
  event.stopPropagation()
}

async function startEditing() {
  if (editing.value) return
  draft.value = current.value.label
  editing.value = true
  await nextTick()
  inputEl.value?.focus()
  inputEl.value?.select()
}

function commitEditing() {
  if (!editing.value) return
  const value = draft.value.trim()
  if (value && value !== current.value.label) {
    store.renameNode(current.value.id, value)
  }
  editing.value = false
}

function cancelEditing() {
  editing.value = false
  draft.value = current.value.label
}
</script>

<template>
  <div
    class="activity-node"
    :class="[`shape-${shape}`, { expanded, selected }]"
    :style="{ width: `${size.width}px`, height: `${size.height}px` }"
    @wheel="onWheel"
    @dblclick.stop="startEditing"
  >
    <Handle
      id="connect-top"
      type="source"
      :position="Position.Top"
      class="connect-handle"
    />
    <Handle
      id="connect-right"
      type="source"
      :position="Position.Right"
      class="connect-handle"
    />
    <Handle
      id="connect-bottom"
      type="source"
      :position="Position.Bottom"
      class="connect-handle"
    />
    <Handle
      id="connect-left"
      type="source"
      :position="Position.Left"
      class="connect-handle"
    />

    <div class="node-card" :class="[current.kind, `shape-${shape}`]">
      <input
        v-if="editing"
        ref="inputEl"
        v-model="draft"
        class="node-edit-input"
        @pointerdown.stop
        @click.stop
        @dblclick.stop
        @keydown.stop
        @keydown.enter.prevent="commitEditing"
        @keydown.esc.prevent="cancelEditing"
        @blur="commitEditing"
      >
      <div v-else class="node-label" :title="current.label">{{ current.label }}</div>
      <button
        v-if="hasDetails && !isDecision"
        type="button"
        class="detail-toggle"
        :class="{ open: expanded }"
        :aria-label="expanded ? '收起详情' : '展开详情'"
        :title="expanded ? '收起详情' : '展开详情'"
        @pointerdown.stop
        @click.stop="expanded = !expanded"
      >
        {{ expanded ? '−' : '+' }}
      </button>
    </div>

    <svg
      v-if="shape === 'diamond' && selected"
      class="diamond-outline"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon points="50,0 100,50 50,100 0,50" />
    </svg>

    <div v-if="expanded && current.details" class="node-details">
      <template v-if="current.details.layout">
        <div class="detail-row">
          <span class="detail-key">布局</span>
          <span>{{ current.details.layout.join('、') }}</span>
        </div>
      </template>
      <template v-if="current.details.colorTokens">
        <div class="detail-row">
          <span class="detail-key">颜色</span>
          <span>
            {{ Object.entries(current.details.colorTokens).map(([key, value]) => `${key}: ${value}`).join('；') }}
          </span>
        </div>
      </template>
      <template v-if="current.details.breakpoints">
        <div class="detail-row">
          <span class="detail-key">断点</span>
          <span>{{ current.details.breakpoints.join('；') }}</span>
        </div>
      </template>
      <template v-if="current.details.states">
        <div class="detail-row">
          <span class="detail-key">状态</span>
          <span>{{ current.details.states.join('、') }}</span>
        </div>
      </template>
      <template v-if="current.details.contrast">
        <div class="detail-row">
          <span class="detail-key">对比度</span>
          <span>{{ current.details.contrast }}</span>
        </div>
      </template>
      <template v-if="current.details.inputs">
        <div class="detail-row">
          <span class="detail-key">输入</span>
          <span>{{ current.details.inputs }}</span>
        </div>
      </template>
      <template v-if="current.details.outputs">
        <div class="detail-row">
          <span class="detail-key">输出</span>
          <span>{{ current.details.outputs }}</span>
        </div>
      </template>
      <template v-if="current.details.errors?.length">
        <div class="detail-row">
          <span class="detail-key">错误</span>
          <span>{{ current.details.errors.join('、') }}</span>
        </div>
      </template>
      <template v-if="current.details.data?.length">
        <div class="detail-row">
          <span class="detail-key">数据</span>
          <span>{{ current.details.data.join('；') }}</span>
        </div>
      </template>
      <template v-if="current.details.dependsOn?.length">
        <div class="detail-row">
          <span class="detail-key">依赖</span>
          <span>{{ current.details.dependsOn.join('、') }}</span>
        </div>
      </template>
      <template v-if="current.details.acceptance?.length">
        <div class="detail-row">
          <span class="detail-key">验收</span>
          <span>{{ current.details.acceptance.join('；') }}</span>
        </div>
      </template>
      <template v-if="current.details.terms?.length">
        <div class="detail-row">
          <span class="detail-key">术语</span>
          <span>{{ current.details.terms.join('、') }}</span>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.activity-node {
  position: relative;
  transform: translate(var(--snap-dx, 0px), var(--snap-dy, 0px));
}


.node-card {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  min-height: 0;
  align-items: center;
  justify-content: center;
  padding: 0.5rem 0.65rem;
  overflow: hidden;
  border: 1px solid var(--border-strong);
  border-radius: 0.45rem;
  background: var(--bg-elevated);
  box-shadow: 0 2px 8px rgb(0 0 0 / 6%);
  text-align: center;
}

.node-card.shape-rect {
  border-radius: 0.45rem;
}

.node-card.shape-rounded {
  border-radius: 1rem;
}

.node-card.shape-circle {
  padding: 1rem;
  border-radius: 50%;
}

.node-card.shape-diamond {
  padding: 1.05rem 1.3rem;
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
}

.activity-node.selected .node-card {
  border-color: var(--accent);
  filter: drop-shadow(
    0 0 2px color-mix(in srgb, var(--accent) 70%, transparent)
  );
}

.activity-node .node-card.shape-diamond,
.activity-node.selected .node-card.shape-diamond {
  border-color: transparent;
}

.diamond-outline {
  position: absolute;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.diamond-outline polygon {
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.node-label {
  color: var(--text);
  font-size: 0.74rem;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.node-edit-input {
  width: 100%;
  min-width: 0;
  padding: 0.1rem 0.2rem;
  border: 1px solid var(--accent);
  border-radius: 0.25rem;
  outline: none;
  background: var(--bg-elevated);
  color: var(--text);
  font: inherit;
  font-size: 0.72rem;
  font-weight: 600;
  text-align: center;
}

.node-card.shape-circle .node-label {
  font-size: 0.68rem;
}

.node-card.ui {
  border-color: color-mix(in srgb, #3b82f6 45%, var(--border-strong));
  background: color-mix(in srgb, #3b82f6 8%, var(--bg-elevated));
}

.node-card.action {
  background: var(--surface);
}

.node-card.api {
  border-color: color-mix(in srgb, #d97706 45%, var(--border-strong));
  background: color-mix(in srgb, #d97706 7%, var(--bg-elevated));
}

.node-card.service {
  border-color: color-mix(in srgb, #7c3aed 45%, var(--border-strong));
  background: color-mix(in srgb, #7c3aed 7%, var(--bg-elevated));
}

.node-card.data {
  border-color: color-mix(in srgb, #15803d 45%, var(--border-strong));
  background: color-mix(in srgb, #15803d 7%, var(--bg-elevated));
}

.node-card.result {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 14%, var(--bg-elevated));
}

.node-card.decision {
  border-color: color-mix(in srgb, #d97706 65%, var(--border-strong));
  background: color-mix(in srgb, #f59e0b 20%, var(--bg-elevated));
}

.node-card.decision .node-label {
  font-size: 0.68rem;
}

.detail-toggle {
  position: absolute;
  top: 0.25rem;
  right: 0.25rem;
  display: flex;
  width: 1rem;
  height: 1rem;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 0.25rem;
  background: var(--bg-elevated);
  color: var(--text-muted);
  font-size: 0.7rem;
  line-height: 1;
  cursor: pointer;
}

.detail-toggle:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.activity-node.expanded {
  z-index: 5;
}

.activity-node.expanded .node-card {
  text-align: left;
}

.activity-node.expanded .node-label {
  padding-right: 1rem;
}

.node-details {
  margin-top: 0.25rem;
  max-height: 260px;
  padding: 0.5rem 0.6rem;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 0.4rem;
  background: var(--bg-elevated);
  color: var(--text);
  font-size: 0.66rem;
  line-height: 1.55;
  text-align: left;
}

.detail-row {
  display: flex;
  gap: 0.4rem;
  padding: 0.15rem 0;
  border-bottom: 1px solid color-mix(in srgb, var(--border) 55%, transparent);
}

.detail-row:last-child {
  border-bottom: none;
}

.detail-key {
  flex: none;
  width: 2.2rem;
  color: var(--text-faint);
}

.activity-node :deep(.connect-handle) {
  z-index: 3;
  width: 9px;
  height: 9px;
  border: 2px solid var(--accent);
  background: var(--bg-elevated);
  opacity: 0;
  pointer-events: none;
  transition:
    opacity 0.15s ease,
    background 0.15s ease;
}

.activity-node:hover :deep(.connect-handle),
.activity-node.selected :deep(.connect-handle) {
  opacity: 1;
  pointer-events: all;
}

.activity-node :deep(.connect-handle:hover) {
  background: var(--accent);
}

.activity-node :deep(.connect-handle.connecting) {
  background: var(--accent);
}

</style>
