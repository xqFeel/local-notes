export type TreeNodeKind = 'markdown' | 'flow' | 'other'

export interface TreeNode {
  name: string
  path: string
  type: 'dir' | 'file'
  mtime_ns?: number
  size?: number
  is_markdown?: boolean
  fileKind?: TreeNodeKind
  children?: TreeNode[]
}

export interface TreeResponse {
  root: string
  nodes: TreeNode[]
}
