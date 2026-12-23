export interface NodeTheme {
  id: string
  label: string
  color: string
}

export const NODE_THEMES: NodeTheme[] = [
  { id: 'blue', label: '蓝', color: '#3b82f6' },
  { id: 'cyan', label: '青', color: '#0891b2' },
  { id: 'violet', label: '紫', color: '#7c3aed' },
  { id: 'green', label: '绿', color: '#16a34a' },
  { id: 'amber', label: '琥珀', color: '#d97706' },
  { id: 'rose', label: '玫红', color: '#e11d48' },
  { id: 'slate', label: '灰蓝', color: '#64748b' },
]

export function nodeThemeById(id?: string): NodeTheme | undefined {
  if (!id) return undefined
  return NODE_THEMES.find((theme) => theme.id === id)
}
