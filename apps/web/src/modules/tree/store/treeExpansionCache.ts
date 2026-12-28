const STORAGE_KEY = 'local-notes:tree-last-route:v1'

export interface LastTreeRoute {
  groupId?: string
  path: string
}

let cached: LastTreeRoute | null | undefined

function readLastTreeRoute(): LastTreeRoute | null {
  if (cached !== undefined) return cached
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      cached = null
      return null
    }
    const parsed = JSON.parse(raw) as { groupId?: unknown; path?: unknown }
    if (typeof parsed.path !== 'string' || !parsed.path) {
      cached = null
      return null
    }
    cached = {
      groupId: typeof parsed.groupId === 'string' && parsed.groupId ? parsed.groupId : undefined,
      path: parsed.path,
    }
    return cached
  } catch {
    cached = null
    return null
  }
}

/** Remember the last document route so its ancestor chain can reopen after a reload. */
export function rememberLastTreeRoute(route: LastTreeRoute): void {
  const previous = readLastTreeRoute()
  if (
    previous &&
    (previous.groupId ?? '') === (route.groupId ?? '') &&
    previous.path === route.path
  ) {
    return
  }
  cached = {
    groupId: route.groupId || undefined,
    path: route.path,
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cached))
  } catch {
    // Ignore storage failures; expansion still follows the live route.
  }
}

export function getLastTreeRoute(): LastTreeRoute | null {
  return readLastTreeRoute()
}

export function isTreeNodeInLastChain(nodePath: string, groupId?: string): boolean {
  const last = readLastTreeRoute()
  if (!last) return false
  if ((last.groupId ?? undefined) !== (groupId ?? undefined)) return false
  return last.path === nodePath || last.path.startsWith(`${nodePath}/`)
}

export function isGroupInLastChain(groupId: string): boolean {
  return readLastTreeRoute()?.groupId === groupId
}
