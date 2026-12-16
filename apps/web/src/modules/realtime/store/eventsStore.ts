import { create } from 'zustand'

export interface ServerEvent {
  type: string
  path?: string
  change?: string
  [key: string]: unknown
}

interface EventsState {
  connected: boolean
  version: number
  lastEvent: ServerEvent | null
  connect: () => void
  disconnect: () => void
}

let socket: WebSocket | null = null
let retry = 0
let retryTimer: number | undefined
let pingTimer: number | undefined

export const useEventsStore = create<EventsState>((set, get) => ({
  connected: false,
  version: 0,
  lastEvent: null,

  connect: () => {
    if (
      socket &&
      (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
    ) {
      return
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const current = new WebSocket(`${protocol}//${window.location.host}/ws`)
    socket = current

    current.onopen = () => {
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
        set({ lastEvent: message, version: state.version + 1 })
      } catch {
        // Ignore malformed messages.
      }
    }

    current.onclose = () => {
      set({ connected: false })
      socket = null
      window.clearInterval(pingTimer)
      const delay = Math.min(5000, 500 * 2 ** Math.min(retry, 4))
      retry += 1
      window.clearTimeout(retryTimer)
      retryTimer = window.setTimeout(() => get().connect(), delay)
    }

    current.onerror = () => current.close()
  },

  disconnect: () => {
    window.clearTimeout(retryTimer)
    window.clearInterval(pingTimer)
    socket?.close()
    socket = null
    set({ connected: false })
  },
}))
