import { api, docPathToUrl, DND_MIME, normalizeEntryName, routePathFromParam } from '@custom-notes/shared'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { confirmAction, notice } from '@/modules/feedback'
import { useTreeStore } from '../store/treeStore'
import type { TreeNode } from '../model/types'
import { TreeNodeView } from '../components/TreeNodeView'

export interface TreeNodeContainerProps {
  node: TreeNode
  selectedPath: string
  onSelect: (node: TreeNode) => void
  onCreateFolder: (node: TreeNode) => void
  onAddDoc: (node: TreeNode) => void
}

function parentPath(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

function joinPath(base: string, name: string): string {
  return base ? `${base}/${name}` : name
}

/** Container for a tree node: expansion, drag source, rename and delete actions. */
export function TreeNodeContainer({
  node,
  selectedPath,
  onSelect,
  onCreateFolder,
  onAddDoc,
}: TreeNodeContainerProps) {
  const navigate = useNavigate()
  const params = useParams()
  const currentPath = routePathFromParam(params['*'])
  const refresh = useTreeStore((state) => state.refresh)

  const [open, setOpen] = useState(node.type === 'dir' && node.path.split('/').length <= 1)
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [busy, setBusy] = useState(false)

  function activate() {
    if (renaming) return
    if (node.type === 'dir') {
      setOpen((value) => !value)
      return
    }
    onSelect(node)
  }

  function onDragStart(event: React.DragEvent<HTMLDivElement>) {
    if (node.type !== 'file' || node.is_markdown === false || renaming || !event.dataTransfer) {
      event.preventDefault()
      return
    }
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(DND_MIME.doc, JSON.stringify({ path: node.path }))
    event.dataTransfer.setData('text/plain', node.path)
  }

  function startRename() {
    setRenameValue(node.name)
    setRenaming(true)
  }

  function cancelRename() {
    setRenaming(false)
    setRenameValue('')
  }

  function targetPath(name: string): string {
    const trimmed = name.trim()
    if (!trimmed) return ''
    const fileName =
      node.type === 'file' && !/\.(md|markdown)$/i.test(trimmed) ? `${trimmed}.md` : trimmed
    return joinPath(parentPath(node.path), fileName)
  }

  async function commitRename() {
    if (busy || !renaming) return
    const normalized = normalizeEntryName(renameValue, node.type === 'dir' ? 'folder' : 'doc')
    if (normalized.error) {
      notice.error(normalized.error)
      return
    }
    const name = normalized.name
    if (!name || name === node.name) {
      cancelRename()
      return
    }
    const target = targetPath(name)
    if (!target) {
      cancelRename()
      return
    }

    setBusy(true)
    try {
      await api.post(node.type === 'dir' ? '/folders/rename' : '/files/rename', {
        from: node.path,
        to: target,
      })
      cancelRename()
      await refresh()
      if (currentPath === node.path) {
        navigate(docPathToUrl(target))
      } else if (node.type === 'dir' && currentPath.startsWith(`${node.path}/`)) {
        const next = target + currentPath.slice(node.path.length)
        navigate(docPathToUrl(next))
      }
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '重命名失败')
    } finally {
      setBusy(false)
    }
  }

  async function deleteItem() {
    const confirmed = await confirmAction({
      title: '删除',
      message: `删除 ${node.name}？此操作不可撤销。`,
      confirmText: '删除',
      danger: true,
    })
    if (!confirmed) return
    setBusy(true)
    try {
      await api.del(
        node.type === 'dir'
          ? `/folders?path=${encodeURIComponent(node.path)}`
          : `/files?path=${encodeURIComponent(node.path)}`,
      )
      await refresh()
      if (
        currentPath === node.path ||
        (node.type === 'dir' && currentPath.startsWith(`${node.path}/`))
      ) {
        navigate('/doc')
      }
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '删除失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <TreeNodeView
      node={node}
      selected={node.type === 'file' && node.path === selectedPath}
      open={open}
      renaming={renaming}
      renameValue={renameValue}
      busy={busy}
      onActivate={activate}
      onDragStart={onDragStart}
      onRenameChange={setRenameValue}
      onRenameCommit={() => void commitRename()}
      onRenameCancel={cancelRename}
      onStartRename={startRename}
      onCreateFolder={() => onCreateFolder(node)}
      onAddDoc={() => onAddDoc(node)}
      onDelete={() => void deleteItem()}
    >
      {node.type === 'dir' && open && node.children?.length
        ? node.children.map((child) => (
            <TreeNodeContainer
              key={child.path}
              node={child}
              selectedPath={selectedPath}
              onSelect={onSelect}
              onCreateFolder={onCreateFolder}
              onAddDoc={onAddDoc}
            />
          ))
        : null}
    </TreeNodeView>
  )
}
