import { api } from '@local-notes/shared'
import type {
  CopyTaskStatus,
  InspectResult,
  LinkedFileResponse,
  LinkedFlowFile,
  LinkedGroup,
  LinkedMarkdownFile,
  LinkedPermission,
  LinkedTreeResponse,
  WorkspaceInspection,
} from '../model/types'

function groupPath(groupId: string, suffix: string): string {
  return `/linked-groups/${encodeURIComponent(groupId)}${suffix}`
}

export const folderImportApi = {
  pickFolder: (): Promise<{ cancelled: boolean; path?: string }> =>
    api.post('/system/pick-folder'),

  inspectWorkspace: (path: string): Promise<WorkspaceInspection> =>
    api.post('/workspace/inspect', { path }),

  inspect: (path: string): Promise<InspectResult> =>
    api.post('/import/inspect', { path }),

  startCopy: (path: string, targetName: string): Promise<{ taskId: string }> =>
    api.post('/import/copy/start', { path, target_name: targetName }),

  copyStatus: (taskId: string): Promise<CopyTaskStatus> =>
    api.get(`/import/copy/status/${encodeURIComponent(taskId)}`),

  cancelCopy: (taskId: string): Promise<CopyTaskStatus> =>
    api.post(`/import/copy/${encodeURIComponent(taskId)}/cancel`),
}

export const linkedGroupsApi = {
  list: (): Promise<{ items: LinkedGroup[] }> => api.get('/linked-groups'),

  create: (path: string, permission: LinkedPermission): Promise<LinkedGroup> =>
    api.post('/linked-groups', { path, permission }),

  updatePermission: (groupId: string, permission: LinkedPermission): Promise<LinkedGroup> =>
    api.patch(groupPath(groupId, ''), { permission }),

  remove: (groupId: string): Promise<void> => api.del(groupPath(groupId, '')),

  reveal: (groupId: string): Promise<{ opened: boolean }> =>
    api.post(groupPath(groupId, '/reveal')),

  tree: (groupId: string, path?: string): Promise<LinkedTreeResponse> =>
    api.get(
      groupPath(groupId, path ? `/tree?path=${encodeURIComponent(path)}` : '/tree'),
    ),

  readFile: (groupId: string, path: string): Promise<LinkedFileResponse> =>
    api.get(groupPath(groupId, `/file?path=${encodeURIComponent(path)}`)),

  writeContent: (
    groupId: string,
    payload: { path: string; content?: string; flow?: unknown; base_hash?: string },
  ): Promise<LinkedFileResponse> => api.put(groupPath(groupId, '/file/content'), payload),

  createFile: (
    groupId: string,
    path: string,
    content = '',
  ): Promise<LinkedMarkdownFile> =>
    api.post(groupPath(groupId, '/files'), { path, content }),

  createFlow: (
    groupId: string,
    path: string,
    flow: unknown,
  ): Promise<LinkedFlowFile> =>
    api.post(groupPath(groupId, '/files'), { path, flow }),

  renameFile: (groupId: string, from: string, to: string): Promise<{ from: string; to: string }> =>
    api.post(groupPath(groupId, '/files/rename'), { from, to }),

  deleteFile: (groupId: string, path: string): Promise<void> =>
    api.del(groupPath(groupId, `/files?path=${encodeURIComponent(path)}`)),

  createFolder: (groupId: string, path: string): Promise<{ path: string }> =>
    api.post(groupPath(groupId, '/folders'), { path }),

  renameFolder: (
    groupId: string,
    from: string,
    to: string,
  ): Promise<{ from: string; to: string }> =>
    api.post(groupPath(groupId, '/folders/rename'), { from, to }),

  deleteFolder: (groupId: string, path: string, recursive = false): Promise<void> =>
    api.del(
      groupPath(
        groupId,
        `/folders?path=${encodeURIComponent(path)}${recursive ? '&recursive=1' : ''}`,
      ),
    ),

  uploadAsset: (
    groupId: string,
    notePath: string,
    file: File,
  ): Promise<{ path: string; url: string; size: number }> => {
    const form = new FormData()
    form.append('note_path', notePath)
    form.append('file', file)
    return api.upload(groupPath(groupId, '/assets'), form)
  },

  assetUrl: (groupId: string, path: string): string =>
    `/api${groupPath(groupId, `/asset?path=${encodeURIComponent(path)}`)}`,
}
