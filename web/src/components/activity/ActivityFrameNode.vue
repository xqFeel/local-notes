<script setup lang="ts">
import '@vue-flow/node-resizer/dist/style.css'

import { NodeResizer } from '@vue-flow/node-resizer'

import { useActivityStore, type ActivityFrame } from '@/stores/activity'

const props = defineProps<{ data: ActivityFrame; selected?: boolean }>()

const store = useActivityStore()

function onResizeEnd(event: {
  params: { x: number; y: number; width: number; height: number }
}) {
  const frame = store.frames.find((item) => item.id === props.data.id)
  if (!frame) return

  const next = {
    x: Number.isFinite(event.params.x) ? Math.round(event.params.x) : frame.x,
    y: Number.isFinite(event.params.y) ? Math.round(event.params.y) : frame.y,
    width: Math.round(event.params.width),
    height: Math.round(event.params.height),
  }
  const old = {
    x: frame.x,
    y: frame.y,
    width: frame.width,
    height: frame.height,
  }
  const dx = next.x - old.x
  const dy = next.y - old.y
  const dw = next.width - old.width
  const dh = next.height - old.height

  for (const other of store.frames) {
    if (other.id === frame.id) continue
    const horizontalOverlap =
      other.x < old.x + old.width && other.x + other.width > old.x
    const verticalOverlap =
      other.y < old.y + old.height && other.y + other.height > old.y

    if (other.y >= old.y + old.height && horizontalOverlap) {
      other.y += dy + dh
    } else if (other.y + other.height <= old.y && horizontalOverlap) {
      other.y += dy
    }

    if (other.x >= old.x + old.width && verticalOverlap) {
      other.x += dx + dw
    } else if (other.x + other.width <= old.x && verticalOverlap) {
      other.x += dx
    }
  }

  frame.x = next.x
  frame.y = next.y
  frame.width = next.width
  frame.height = next.height
  store.version += 1
}
</script>

<template>
  <div class="frame-node">
    <NodeResizer
      :min-width="380"
      :min-height="220"
      :is-visible="selected"
      color="#94a3b8"
      @resize-end="onResizeEnd"
    />
    <div class="frame-handle">
      <span class="frame-title">{{ data.title }}</span>
    </div>
  </div>
</template>

<style scoped>
.frame-node {
  position: relative;
  width: 100%;
  height: 100%;
  border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
  border-radius: 6px;
  background: color-mix(in srgb, var(--bg-elevated) 45%, transparent);
  pointer-events: none;
}

.frame-handle {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  height: 30px;
  pointer-events: auto;
  cursor: move;
}

.frame-title {
  position: absolute;
  top: 0.35rem;
  left: 0.5rem;
  color: var(--text-muted);
  font-size: 0.66rem;
  font-weight: 600;
  pointer-events: none;
}

.frame-node :deep(.vue-flow__resize-control) {
  pointer-events: auto;
}
</style>
