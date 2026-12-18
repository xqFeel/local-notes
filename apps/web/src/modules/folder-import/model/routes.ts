import type { LinkedPermission } from './types'

function encodePath(path: string): string {
  return path
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

export function linkedDocUrl(groupId: string, path: string): string {
  return `/linked/${encodeURIComponent(groupId)}/doc/${encodePath(path)}`
}

export function linkedFlowUrl(groupId: string, path: string): string {
  return `/linked/${encodeURIComponent(groupId)}/flow/${encodePath(path)}`
}

export function permissionLabel(permission: LinkedPermission): string {
  if (permission === 'edit') return '可编辑'
  if (permission === 'full') return '全部权限'
  return '只读'
}

export function permissionDescription(permission: LinkedPermission): string {
  if (permission === 'edit') {
    return '只能修改已有 Markdown、文档视图或 Flow 内容并保存；不能新建、重命名、移动、删除文件或目录，也不能上传新附件。'
  }
  if (permission === 'full') {
    return '可以编辑内容，也可以新建、重命名、移动、删除文件和目录以及上传附件，与 Vault 内的操作相同。'
  }
  return '只能查看目录、Markdown、源码、文档视图和 Flow，不能修改内容或目录。'
}
