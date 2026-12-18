export type EntryKind = 'doc' | 'folder' | 'flow'

export interface NameResult {
  name: string
  error?: string
}

const INVALID_CHARS = /[\\/:*?"<>|]/

export function normalizeEntryName(raw: string, kind: EntryKind): NameResult {
  const name = raw.trim()
  if (!name) return { name, error: '名称不能为空' }
  if (name === '.' || name === '..') return { name, error: '名称不合法' }
  if (INVALID_CHARS.test(name) || [...name].some((char) => char.charCodeAt(0) < 32)) {
    return { name, error: '名称不能包含 \\ / : * ? " < > |' }
  }
  if (name.length > 120) return { name, error: '名称不能超过 120 个字符' }
  if (/[ .]$/.test(name)) return { name, error: '名称不能以空格或点结尾' }
  if (kind === 'doc' && !/\.(md|markdown)$/i.test(name)) {
    return { name: `${name}.md` }
  }
  if (kind === 'flow' && !name.toLowerCase().endsWith('.flow.json')) {
    return { name: `${name}.flow.json` }
  }
  return { name }
}
