import { api } from '@local-notes/shared'
import type { FlowSnapshot } from '../store/activityStore'

export interface FlowDocument extends FlowSnapshot {
  kind: string
  schemaVersion: number
  updatedAt?: string
  dimension?: '2d' | '3d'
  grid?: { unit?: number; max?: [number, number, number] }
}

export interface FlowFileResponse {
  path: string
  flow: FlowDocument
  hash: string
  mtime_ns: number
}

export const FLOW_KIND = 'local-notes.flow'
export const FLOW_SCHEMA_VERSION = 1

export async function fetchFlowFile(path: string): Promise<FlowFileResponse> {
  return api.get<FlowFileResponse>(`/flows?path=${encodeURIComponent(path)}`)
}

export async function createFlowFile(path: string, flow: FlowDocument): Promise<FlowFileResponse> {
  return api.post<FlowFileResponse>('/flows', { path, flow })
}

export async function saveFlowFile(
  path: string,
  flow: FlowDocument,
  baseHash?: string,
): Promise<FlowFileResponse> {
  return api.put<FlowFileResponse>('/flows', {
    path,
    flow,
    base_hash: baseHash || undefined,
  })
}

export async function renameFlowFile(source: string, target: string): Promise<{ from: string; to: string }> {
  return api.post<{ from: string; to: string }>('/flows/rename', { from: source, to: target })
}

export async function deleteFlowFile(path: string): Promise<void> {
  await api.del(`/flows?path=${encodeURIComponent(path)}`)
}
