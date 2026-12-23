import { create } from 'zustand'
import { invalidateCachedDocContent } from '@local-notes/shared'

export interface FileChange {
  path: string
  change: string
}

export interface ServerEvent {
  type: string
  path?: string
  change?: string
  changes?: FileChange[]
  [key: string]: unknown
}

interface EventsState {
  connected: boolean
  version: number
  lastEvent: ServerEvent | null
  fileChangeVersion: number
  lastFileChanges: FileChange[]
  connect: () => void
  disconnect: () => void
}

let socket: WebSocket | null = null
let retry = 0
let retryTimer: number | undefined
let pingTimer: number | undefined
let intentionalClose = false

export const useEventsStore = create<EventsState>((set, get) => ({
  connected: false,
  version: 0,
  lastEvent: null,
  fileChangeVersion: 0,
  lastFileChanges: [],

  connect: () => {
    if (
      socket &&
      (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
    ) {
      return
    }
    intentionalClose = false

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const current = new WebSocket(`${protocol}//${window.location.host}/ws`)
    socket = current

    current.onopen = () => {
      if (socket !== current) return
      set({ connected: true })
      retry = 0
      window.clearInterval(pingTimer)
      pingTimer = window.setInterval(() => {
        if (socket?.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'ping' }))
        }
      }, 25000)
    }

    current.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data) as ServerEvent
        if (message.type === 'pong') return
        const state = get()
        if (message.type === 'file.changed' && typeof message.path === 'string') {
          invalidateCachedDocContent(message.path)
          set({
            lastEvent: message,
            version: state.version + 1,
            fileChangeVersion: state.fileChangeVersion + 1,
            lastFileChanges: [
              { path: message.path, change: message.change ?? 'modified' },
            ],
          })
          return
        }
        if (message.type === 'files.changed' && Array.isArray(message.changes)) {
          const changes = message.changes.filter(
            (item): item is FileChange =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as { path?: unknown }).path === 'string',
          )
          for (const change of changes) invalidateCachedDocContent(change.path)
          set({
            lastEvent: message,
            version: state.version + 1,
            fileChangeVersion: state.fileChangeVersion + 1,
            lastFileChanges: changes,
          })
          return
        }
        set({ lastEvent: message, version: state.version + 1 })
      } catch {
        // Ignore malformed messages.
      }
    }

    current.onclose = () => {
      if (socket !== current) return
      set({ connected: false })
      socket = null
      window.clearInterval(pingTimer)
      if (intentionalClose) return
      const delay = Math.min(5000, 500 * 2 ** Math.min(retry, 4))
      retry += 1
      window.clearTimeout(retryTimer)
      retryTimer = window.setTimeout(() => get().connect(), delay)
    }

    current.onerror = () => current.close()
  },

  disconnect: () => {
    intentionalClose = true
    window.clearTimeout(retryTimer)
    window.clearInterval(pingTimer)
    const current = socket
    socket = null
    current?.close()
    set({ connected: false })
  },
}))
