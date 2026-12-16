import type { ActivityEdgeType } from '../store/activityStore'

export const EDGE_STYLES: Record<
  ActivityEdgeType,
  { color: string; dash?: string; label?: string }
> = {
  flow: { color: '#3b82f6', label: '流转' },
  yes: { color: '#16a34a', label: 'Yes' },
  no: { color: '#64748b', label: 'No' },
  error: { color: '#dc2626', dash: '6 4', label: '异常' },
  async: { color: '#7c3aed', dash: '2 4', label: '异步' },
  response: { color: '#16a34a', dash: '4 4', label: '响应' },
}

export const EDGE_TYPE_OPTIONS: Array<{ value: ActivityEdgeType; label: string }> = [
  { value: 'flow', label: '正常流转' },
  { value: 'yes', label: '条件 Yes' },
  { value: 'no', label: '条件 No' },
  { value: 'error', label: '异常' },
  { value: 'async', label: '异步' },
  { value: 'response', label: '响应' },
]
