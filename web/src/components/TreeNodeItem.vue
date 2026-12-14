<script setup lang="ts">
import { Dropdown } from 'floating-vue'
import { computed, nextTick, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import { confirmAction } from '@/composables/confirm'
import { notice } from '@/composables/notice'
import { useTreeStore, type TreeNode } from '@/stores/tree'
import { normalizeEntryName } from '@/utils/names'

defineOptions({ name: 'TreeNodeItem' })

const props = defineProps<{
  node: TreeNode
  selected: string
}>()

const emit = defineEmits<{
  select: [node: TreeNode]
  'create-folder': [node: TreeNode]
  'add-doc': [node: TreeNode]
}>()

const route = useRoute()
const router = useRouter()
const tree = useTreeStore()

const open = ref(props.node.type === 'dir' && props.node.path.split('/').length <= 1)
const menu = ref<InstanceType<typeof Dropdown> | null>(null)
const renaming = ref(false)
const renameValue = ref('')
const renameInput = ref<HTMLInputElement | null>(null)
const busy = ref(false)

const currentPath = computed(() => {
  const match = route.params.pathMatch
  return Array.isArray(match) ? match.join('/') : (match ?? '')
})

function parentPath(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

function joinPath(base: string, name: string): string {
  return base ? `${base}/${name}` : name
}

function hideMenu() {
  ;(menu.value as unknown as { hide: () => void } | null)?.hide()
}

function activate() {
  if (renaming.value) return
  if (props.node.type === 'dir') {
    open.value = !open.value
    return
  }
  emit('select', props.node)
}

function onDragStart(event: DragEvent) {
  if (
    props.node.type !== 'file' ||
    props.node.is_markdown === false ||
    renaming.value ||
    !event.dataTransfer
  ) {
    event.preventDefault()
    return
  }
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData(
    'application/x-custom-notes-doc',
    JSON.stringify({ path: props.node.path }),
  )
  event.dataTransfer.setData('text/plain', props.node.path)
}

function startRename() {
  hideMenu()
  renameValue.value = props.node.name
  renaming.value = true
  void nextTick(() => {
    renameInput.value?.focus()
    renameInput.value?.select()
  })
}

function cancelRename() {
  renaming.value = false
  renameValue.value = ''
}

function targetPath(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return ''
  const fileName =
    props.node.type === 'file' && !/\.(md|markdown)$/i.test(trimmed)
      ? `${trimmed}.md`
      : trimmed
  return joinPath(parentPath(props.node.path), fileName)
}

async function commitRename() {
  if (busy.value || !renaming.value) return
  const normalized = normalizeEntryName(
    renameValue.value,
    props.node.type === 'dir' ? 'folder' : 'doc',
  )
  if (normalized.error) {
    notice.error(normalized.error)
    return
  }
  const name = normalized.name
  if (!name || name === props.node.name) {
    cancelRename()
    return
  }
  const target = targetPath(name)
  if (!target) {
    cancelRename()
    return
  }

  busy.value = true
  try {
    await api.post(
      props.node.type === 'dir' ? '/folders/rename' : '/files/rename',
      { from: props.node.path, to: target },
    )
    cancelRename()
    await tree.refresh()
    const current = currentPath.value
    if (current === props.node.path) {
      void router.push({ name: 'document', params: { pathMatch: target.split('/') } })
    } else if (
      props.node.type === 'dir' &&
      current.startsWith(`${props.node.path}/`)
    ) {
      const next = target + current.slice(props.node.path.length)
      void router.push({ name: 'document', params: { pathMatch: next.split('/') } })
    }
  } catch (error) {
    notice.error(error instanceof Error ? error.message : '重命名失败')
  } finally {
    busy.value = false
  }
}

async function deleteItem() {
  hideMenu()
  const confirmed = await confirmAction({
    title: '删除',
    message: `删除 ${props.node.name}？此操作不可撤销。`,
    confirmText: '删除',
    danger: true,
  })
  if (!confirmed) return
  busy.value = true
  try {
    await api.del(
      props.node.type === 'dir'
        ? `/folders?path=${encodeURIComponent(props.node.path)}`
        : `/files?path=${encodeURIComponent(props.node.path)}`,
    )
    await tree.refresh()
    const current = currentPath.value
    if (
      current === props.node.path ||
      (props.node.type === 'dir' && current.startsWith(`${props.node.path}/`))
    ) {
      void router.push('/doc')
    }
  } catch (error) {
    notice.error(error instanceof Error ? error.message : '删除失败')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <li class="tree-item">
    <div
      class="tree-row"
      :class="{
        selected: node.type === 'file' && node.path === selected,
        muted: node.type === 'file' && node.is_markdown === false,
      }"
      :draggable="node.type === 'file' && node.is_markdown !== false && !renaming"
      @click="activate"
      @dragstart="onDragStart"
    >
      <span class="tree-caret">{{ node.type === 'dir' ? (open ? '▾' : '▸') : '' }}</span>

      <input
        v-if="renaming"
        ref="renameInput"
        v-model="renameValue"
        class="tree-rename"
        :disabled="busy"
        @click.stop
        @keydown.enter.prevent="commitRename"
        @keydown.esc.prevent="cancelRename"
        @blur="cancelRename"
      >
      <span v-else class="tree-label">{{ node.name }}</span>

      <Dropdown
        v-if="!renaming"
        ref="menu"
        placement="bottom-end"
        :distance="4"
        :triggers="['click']"
        popper-class="tree-menu-popper"
        @click.stop
      >
        <button
          class="tree-more"
          type="button"
          aria-label="更多操作"
          title="更多操作"
          @click.stop
        >
          ···
        </button>
        <template #popper>
          <div class="tree-menu" @click.stop>
            <button type="button" @click="startRename">重命名</button>
            <button type="button" @click="emit('create-folder', node); hideMenu()">
              创建文件夹
            </button>
            <button type="button" @click="emit('add-doc', node); hideMenu()">
              添加文档
            </button>
            <div class="tree-menu-divider" />
            <button type="button" class="danger" @click="deleteItem">删除</button>
          </div>
        </template>
      </Dropdown>
    </div>

    <ul v-if="node.type === 'dir' && open && node.children?.length" class="tree-children">
      <TreeNodeItem
        v-for="child in node.children"
        :key="child.path"
        :node="child"
        :selected="selected"
        @select="emit('select', $event)"
        @create-folder="emit('create-folder', $event)"
        @add-doc="emit('add-doc', $event)"
      />
    </ul>
  </li>
</template>

<style scoped>
.tree-item {
  list-style: none;
}

.tree-row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-height: 1.75rem;
  padding: 0.125rem 0.25rem 0.125rem 0.375rem;
  border-radius: 0.375rem;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  overflow: hidden;
}

.tree-row:hover {
  background: var(--surface-hover);
}

.tree-row.selected {
  background: var(--surface-hover);
  color: var(--accent);
}

.tree-row.muted {
  color: var(--text-faint);
}

.tree-caret {
  display: inline-block;
  width: 1em;
  flex: none;
  color: var(--text-faint);
}

.tree-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tree-rename {
  flex: 1;
  min-width: 0;
  height: 1.5rem;
  padding: 0 0.25rem;
  font-size: 0.8125rem;
}

.tree-more {
  flex: none;
  width: 1.5rem;
  height: 1.5rem;
  padding: 0;
  border: none;
  border-radius: 0.25rem;
  background: transparent;
  color: var(--text-muted);
  font-size: 0.75rem;
  line-height: 1;
  opacity: 0;
}

.tree-row:hover .tree-more,
.tree-more:focus-visible {
  opacity: 1;
}

.tree-more:hover {
  background: var(--border);
  color: var(--text);
}

.tree-children {
  margin: 0;
  padding-left: 1em;
}
</style>

<style>
.tree-menu-popper .v-popper__inner {
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--bg-elevated);
  box-shadow: 0 10px 32px rgb(0 0 0 / 18%);
}

.tree-menu {
  display: flex;
  min-width: 9rem;
  flex-direction: column;
  padding: 0.25rem;
}

.tree-menu button {
  padding: 0.375rem 0.5rem;
  border: none;
  border-radius: 0.25rem;
  background: transparent;
  font-size: 0.8125rem;
  text-align: left;
}

.tree-menu button:hover {
  background: var(--surface-hover);
}

.tree-menu button.danger {
  color: var(--danger);
}

.tree-menu-divider {
  height: 1px;
  margin: 0.25rem;
  background: var(--border);
}
</style>
