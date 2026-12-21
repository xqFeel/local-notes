import { api, isFlowFileName, routePathFromParam } from '@local-notes/shared'
import { Tooltip, TrashIcon } from '@local-notes/ui'
import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { confirmAction, notice } from '@/modules/feedback'
import { linkedGroupsApi, useLinkedGroupsStore } from '@/modules/folder-import'
import { useTreeSelectionStore, type BatchDeleteEntry } from '../store/treeSelectionStore'
import { useTreeStore } from '../store/treeStore'

function isFlowNode(entry: BatchDeleteEntry): boolean {
  return (
    entry.node.type === 'file' &&
    (entry.node.fileKind === 'flow' || isFlowFileName(entry.node.name))
  )
}

function pruneNestedEntries(entries: BatchDeleteEntry[]): BatchDeleteEntry[] {
  const dirsByGroup = new Map<string, string[]>()
  for (const entry of entries) {
    if (entry.node.type !== 'dir') continue
    const scope = entry.groupId ?? ''
    const dirs = dirsByGroup.get(scope) ?? []
    dirs.push(entry.node.path)
    dirsByGroup.set(scope, dirs)
  }
  return entries.filter((entry) => {
    const dirs = dirsByGroup.get(entry.groupId ?? '') ?? []
    return !dirs.some(
      (dir) =>
        dir !== entry.node.path &&
        (entry.node.path === dir || entry.node.path.startsWith(`${dir}/`)),
    )
  })
}

async function deleteEntry(entry: BatchDeleteEntry): Promise<void> {
  const { node, groupId } = entry
  if (groupId) {
    if (node.type === 'dir') await linkedGroupsApi.deleteFolder(groupId, node.path, true)
    else await linkedGroupsApi.deleteFile(groupId, node.path)
    return
  }
  if (node.type === 'dir') {
    await api.del(`/folders?path=${encodeURIComponent(node.path)}&recursive=1`)
  } else if (isFlowNode(entry)) {
    await api.del(`/flows?path=${encodeURIComponent(node.path)}`)
  } else {
    await api.del(`/files?path=${encodeURIComponent(node.path)}`)
  }
}

/** Batch-delete action shown beside the sidebar "more" button while selecting. */
export function BatchDeleteActionContainer() {
  const active = useTreeSelectionStore((state) => state.active)
  const selected = useTreeSelectionStore((state) => state.selected)
  const exit = useTreeSelectionStore((state) => state.exit)
  const location = useLocation()
  const navigate = useNavigate()
  const params = useParams()
  const [busy, setBusy] = useState(false)

  const entries = Object.values(selected)
  const count = entries.length

  useEffect(() => {
    if (!active) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') exit()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [active, exit])

  if (!active) return null

  async function runDelete() {
    if (busy || !entries.length) return
    const targets = pruneNestedEntries(entries)
    const hasFolder = targets.some((entry) => entry.node.type === 'dir')
    const hasLinked = targets.some((entry) => Boolean(entry.groupId))
    const confirmed = await confirmAction({
      title: '批量删除',
      message: [
        `确定删除选中的 ${targets.length} 项？此操作不可撤销。`,
        hasFolder ? '包含文件夹时，将递归删除文件夹中的全部内容。' : '',
        hasLinked ? '包含引用组内容时，将直接删除外部文件夹中的对应内容。' : '',
      ]
        .filter(Boolean)
        .join('\n'),
      confirmText: '删除',
      danger: true,
    })
    if (!confirmed) return

    setBusy(true)
    const routeGroupId = location.pathname.startsWith('/linked/') ? params.groupId : undefined
    const currentPath = routePathFromParam(params['*'])
    const deletesCurrent =
      Boolean(currentPath) &&
      targets.some((entry) => {
        const sameScope = entry.groupId
          ? entry.groupId === routeGroupId
          : !location.pathname.startsWith('/linked/')
        if (!sameScope) return false
        return (
          entry.node.path === currentPath ||
          (entry.node.type === 'dir' && currentPath.startsWith(`${entry.node.path}/`))
        )
      })

    let deleted = 0
    let firstError = ''
    const touchedGroups = new Set<string>()
    let touchedVault = false
    for (const entry of targets) {
      try {
        await deleteEntry(entry)
        deleted += 1
        if (entry.groupId) touchedGroups.add(entry.groupId)
        else touchedVault = true
      } catch (error) {
        if (!firstError) {
          firstError = error instanceof Error ? error.message : '删除失败'
        }
      }
    }

    try {
      if (touchedVault) await useTreeStore.getState().refresh()
      await Promise.allSettled(
        [...touchedGroups].map((groupId) =>
          useLinkedGroupsStore.getState().refreshGroup(groupId),
        ),
      )
    } catch {
      // Refresh errors are reported through the tree stores.
    }

    setBusy(false)
    exit()
    if (deleted === targets.length) {
      notice.success(`已删除 ${deleted} 项`)
    } else if (deleted > 0) {
      notice.error(`已删除 ${deleted} 项，${targets.length - deleted} 项失败：${firstError}`)
    } else {
      notice.error(firstError || '批量删除失败')
    }
    if (deletesCurrent) navigate('/doc')
  }

  return (
    <Tooltip content={count ? `批量删除（${count}）` : '批量删除'}>
      <button
        type="button"
        className={clsx('quick-action', 'batch-delete-action', busy && 'is-busy')}
        aria-label="批量删除"
        disabled={!count || busy}
        onClick={() => void runDelete()}
      >
        <TrashIcon />
      </button>
    </Tooltip>
  )
}
