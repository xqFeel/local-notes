export interface TreeNode {
  name: string
  path: string
  type: 'dir' | 'file'
  mtime_ns?: number
  size?: number
  is_markdown?: boolean
  children?: TreeNode[]
}

export interface TreeResponse {
  root: string
  nodes: TreeNode[]
}
