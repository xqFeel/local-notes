import { defineStore } from 'pinia'

export interface ServerEvent {
  type: string
  path?: string
  change?: string
  [key: string]: unknown
}

let socket: WebSocket | null = null
let retry = 0
let retryTimer: number | undefined
let pingTimer: number | undefined

export const useEventsStore = defineStore('events', {
  state: () => ({
    connected: false,
    version: 0,
    lastEvent: null as ServerEvent | null,
  }),
  actions: {
    connect() {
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
        this.connected = true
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
          this.lastEvent = message
          this.version += 1
        } catch {
          // Ignore malformed messages.
        }
      }

      current.onclose = () => {
        this.connected = false
        socket = null
        window.clearInterval(pingTimer)
        const delay = Math.min(5000, 500 * 2 ** Math.min(retry, 4))
        retry += 1
        window.clearTimeout(retryTimer)
        retryTimer = window.setTimeout(() => this.connect(), delay)
      }

      current.onerror = () => current.close()
    },
    disconnect() {
      window.clearTimeout(retryTimer)
      window.clearInterval(pingTimer)
      socket?.close()
      socket = null
      this.connected = false
    },
  },
})
