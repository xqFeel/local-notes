<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    label?: string
    initial?: string
    confirmText?: string
  }>(),
  {
    label: '',
    initial: '',
    confirmText: '确定',
  },
)

const emit = defineEmits<{
  confirm: [value: string]
  cancel: []
}>()

const value = ref('')
const input = ref<HTMLInputElement | null>(null)

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    value.value = props.initial
    await nextTick()
    input.value?.focus()
    input.value?.select()
  },
)

function confirm() {
  const next = value.value.trim()
  if (!next) return
  emit('confirm', next)
}

function cancel() {
  emit('cancel')
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="prompt-overlay">
      <div class="prompt-panel" role="dialog" aria-modal="true" @keydown.esc="cancel">
        <h2>{{ title }}</h2>
        <label v-if="label" class="prompt-label" for="prompt-value">{{ label }}</label>
        <input
          id="prompt-value"
          ref="input"
          v-model="value"
          class="prompt-input"
          @keydown.enter.prevent="confirm"
        >
        <div class="prompt-actions">
          <button class="prompt-cancel" type="button" @click="cancel">取消</button>
          <button
            class="prompt-confirm"
            type="button"
            :disabled="!value.trim()"
            @click="confirm"
          >
            {{ confirmText }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.prompt-overlay {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: rgb(0 0 0 / 35%);
}

.prompt-panel {
  width: min(420px, 100%);
  padding: 1rem;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--bg-elevated);
  box-shadow: 0 18px 60px rgb(0 0 0 / 24%);
}

.prompt-panel h2 {
  margin: 0 0 0.75rem;
  font-size: 0.9375rem;
}

.prompt-label {
  display: block;
  margin-bottom: 0.375rem;
  color: var(--text-muted);
  font-size: 0.75rem;
}

.prompt-input {
  display: block;
  width: 100%;
  height: 3rem;
  padding: 0 0.875rem;
  border: 2px solid var(--border-strong);
  border-radius: 0.5rem;
  background: var(--surface);
  box-shadow: inset 0 1px 2px rgb(0 0 0 / 6%);
  color: var(--text);
  font-size: 1rem;
  transition:
    border-color 120ms ease,
    background 120ms ease,
    box-shadow 120ms ease;
}

.prompt-input:hover {
  border-color: var(--text-faint);
}

.prompt-input:focus {
  border-color: var(--accent);
  background: var(--bg);
  box-shadow:
    0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent),
    inset 0 1px 2px rgb(0 0 0 / 4%);
  outline: none;
}

.prompt-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 0.875rem;
}

.prompt-cancel {
  border-color: var(--border);
  background: var(--surface);
  color: var(--text-muted);
}

.prompt-confirm {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--accent-text);
}

.prompt-confirm:hover:not(:disabled) {
  border-color: var(--accent-hover);
  background: var(--accent-hover);
}
</style>
