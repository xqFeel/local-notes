const KEY = 'custom-notes:recent-docs'
const MAX = 10

export function readRecentDocs(): string[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const value = JSON.parse(raw) as unknown
    if (!Array.isArray(value)) return []
    return value.filter((item): item is string => typeof item === 'string').slice(0, MAX)
  } catch {
    return []
  }
}

export function rememberRecentDoc(path: string): void {
  if (!path) return
  const next = [path, ...readRecentDocs().filter((item) => item !== path)].slice(0, MAX)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage can be unavailable in private mode; recent docs are optional.
  }
}
