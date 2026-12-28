export interface Flow3DNodeTheme {
  id: string
  label: string
  color: string
}

/** Matches the 2D Flow NODE_THEMES palette without importing the React Flow module. */
export const FLOW3D_NODE_THEMES: Flow3DNodeTheme[] = [
  { id: 'blue', label: '蓝', color: '#3b82f6' },
  { id: 'cyan', label: '青', color: '#0891b2' },
  { id: 'violet', label: '紫', color: '#7c3aed' },
  { id: 'green', label: '绿', color: '#16a34a' },
  { id: 'amber', label: '琥珀', color: '#d97706' },
  { id: 'rose', label: '玫红', color: '#e11d48' },
  { id: 'slate', label: '灰蓝', color: '#64748b' },
]

export type Flow3DEdgeColorType = 'flow' | 'yes' | 'no' | 'error' | 'async' | 'response'

export interface Flow3DEdgeTheme {
  id: Flow3DEdgeColorType
  label: string
  color: string
}

/** Matches 2D Flow EDGE_STYLES colors; line color is stored in edge.type. */
export const FLOW3D_EDGE_THEMES: Flow3DEdgeTheme[] = [
  { id: 'flow', label: '蓝', color: '#3b82f6' },
  { id: 'yes', label: '绿', color: '#16a34a' },
  { id: 'no', label: '灰', color: '#64748b' },
  { id: 'error', label: '红', color: '#dc2626' },
  { id: 'async', label: '紫', color: '#7c3aed' },
  { id: 'response', label: '响应', color: '#16a34a' },
]

export function flow3dNodeColor(theme: string | undefined): string {
  return (
    FLOW3D_NODE_THEMES.find((item) => item.id === theme)?.color ??
    FLOW3D_NODE_THEMES[0]!.color
  )
}

export function flow3dEdgeColor(type: string | undefined): string {
  return (
    FLOW3D_EDGE_THEMES.find((item) => item.id === type)?.color ??
    FLOW3D_EDGE_THEMES[0]!.color
  )
}
