import { ApiError } from '../errors'

export const FLOW_SUFFIX = '.flow.json'
export const FLOW_KIND = 'local-notes.flow'
export const FLOW_SCHEMA_VERSION = 1
export const FLOW_TEMPLATE_KIND = 'local-notes.flow-template'
// Files created before the project rename keep working; reads normalize them.
const LEGACY_FLOW_KIND = ['custom', 'notes'].join('-') + '.flow'

export function isFlowName(name: string): boolean {
  return name.toLowerCase().endsWith(FLOW_SUFFIX)
}

export function validateFlow(flow: unknown): Record<string, unknown> {
  if (!flow || typeof flow !== 'object' || Array.isArray(flow)) {
    throw new ApiError(400, 'BAD_REQUEST', '流程文件内容必须是对象')
  }
  const record = flow as Record<string, unknown>
  if (record.kind !== FLOW_KIND && record.kind !== LEGACY_FLOW_KIND) {
    throw new ApiError(400, 'BAD_REQUEST', '流程文件的 kind 必须为 local-notes.flow')
  }
  const version = record.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new ApiError(400, 'BAD_REQUEST', '流程文件的 schemaVersion 必须为正整数')
  }
  const sequence = record.sequence ?? 0
  if (typeof sequence !== 'number' || !Number.isInteger(sequence) || sequence < 0) {
    throw new ApiError(400, 'BAD_REQUEST', '流程文件的 sequence 必须为非负整数')
  }
  for (const key of ['frames', 'nodes', 'edges']) {
    if (!Array.isArray(record[key])) {
      throw new ApiError(400, 'BAD_REQUEST', `流程文件的 ${key} 必须为列表`)
    }
  }
  if (record.dimension !== undefined && record.dimension !== '2d') {
    throw new ApiError(400, 'BAD_REQUEST', '当前版本仅支持 2D 流程')
  }
  return record.kind === FLOW_KIND ? record : { ...record, kind: FLOW_KIND }
}

export function dumpFlow(flow: Record<string, unknown>): string {
  return JSON.stringify(flow, null, 2) + '\n'
}
