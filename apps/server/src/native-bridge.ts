export interface NativeBridge {
  pickFolder?: () => Promise<{ cancelled: boolean; path?: string }>
  revealPath?: (target: string) => Promise<void> | void
}

let currentBridge: NativeBridge | null = null

export function setNativeBridge(bridge: NativeBridge | null): void {
  currentBridge = bridge
}

export function getNativeBridge(): NativeBridge | null {
  return currentBridge
}
