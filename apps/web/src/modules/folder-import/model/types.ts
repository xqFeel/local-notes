import type { FlowSnapshot } from '@/modules/activity'

export type LinkedPermission = 'readonly' | 'edit' | 'full'
export type LinkedGroupStatus = 'ok' | 'missing' | 'unreadable'

export interface LinkedGroup {
  id: string
  path: string
  permission: LinkedPermission
  addedAt: string
  status?: LinkedGroupStatus
  existing?: boolean
}

export interface LinkedTreeNode {
  name: string
  path: string
  type: 'dir' | 'file'
  mtime_ns?: number
  size?: number
  is_markdown?: boolean
  fileKind?: 'markdown' | 'flow' | 'other'
  children?: LinkedTreeNode[]
}

export interface LinkedTreeResponse {
  id: string
  path: string
  permission: LinkedPermission
  status: LinkedGroupStatus
  nodes: LinkedTreeNode[]
  subpath?: string
}

export interface ReferenceIssue {
  source: string
  target: string
  reason: string
}

export interface InspectResult {
  path: string
  name: string
  exists: boolean
  totalFiles: number
  markdownCount: number
  flowCount: number
  attachmentCount: number
  attachmentBytes: number
  totalBytes: number
  skipped: string[]
  referenceAnalysis: {
    insideAttachments: number
    outsideReferences: ReferenceIssue[]
    missingReferences: ReferenceIssue[]
    outsideCount?: number
    missingCount?: number
  }
  warnings: string[]
  copyBlocked: { reason: string; message: string } | null
}

export type CopyTaskState =
  | 'pending'
  | 'copying'
  | 'finalizing'
  | 'indexing'
  | 'done'
  | 'failed'
  | 'cancelled'

export interface CopyTaskStatus {
  taskId: string
  state: CopyTaskState
  totalFiles: number
  copiedFiles: number
  totalBytes: number
  copiedBytes: number
  currentPath: string
  error: string | null
  targetName?: string
  targetPath?: string
  warnings?: string[]
  duplicateNoteIds?: number
  percent?: number
}

export interface LinkedMarkdownFile {
  kind: 'markdown'
  path: string
  content: string
  mtime_ns: number
  size: number
  hash: string
}

export interface LinkedFlowFile {
  kind: 'flow'
  path: string
  flow: FlowSnapshot & {
    kind: string
    schemaVersion: number
    updatedAt?: string
  }
  hash: string
  mtime_ns: number
}

export type LinkedFileResponse = LinkedMarkdownFile | LinkedFlowFile

export interface WorkspaceInspection {
  path: string
  markdown: number
  flows: number
  otherFiles: number
  folders: number
  empty: boolean
  otherExtensions: Array<{ ext: string; count: number }>
  samples: string[]
  truncated: boolean
}
