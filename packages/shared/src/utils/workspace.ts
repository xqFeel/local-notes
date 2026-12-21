const WORKSPACE_READY_KEY = 'local-notes:workspace-ready:v1'

/** Whether the user has confirmed a workspace and unlocked normal features. */
export function readWorkspaceReady(): boolean {
  try {
    return localStorage.getItem(WORKSPACE_READY_KEY) === '1'
  } catch {
    return false
  }
}

export function markWorkspaceReady(): void {
  try {
    localStorage.setItem(WORKSPACE_READY_KEY, '1')
  } catch {
    // Ignore storage failures.
  }
}
