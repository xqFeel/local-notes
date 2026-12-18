import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, WebSocket } from 'ws'

export class RealtimeHub {
  private readonly wss = new WebSocketServer({ noServer: true })
  private readonly clients = new Set<WebSocket>()
  private attached = false

  attach(server: Server): void {
    if (this.attached) return
    this.attached = true
    this.wss.on('connection', (socket: WebSocket) => {
      this.clients.add(socket)
      socket.on('close', () => this.clients.delete(socket))
      socket.on('error', () => {
        this.clients.delete(socket)
      })
      socket.on('message', (data) => {
        let message: Record<string, unknown> = {}
        try {
          const text = typeof data === 'string' ? data : data.toString('utf8')
          const parsed = JSON.parse(text) as unknown
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            message = parsed as Record<string, unknown>
          }
        } catch {
          message = {}
        }
        if (message.type === 'ping' && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'pong' }))
        }
      })
    })

    server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      let pathname = ''
      try {
        pathname = new URL(request.url ?? '/', 'http://localhost').pathname
      } catch {
        pathname = ''
      }
      if (pathname !== '/ws') {
        socket.destroy()
        return
      }
      this.wss.handleUpgrade(request, socket, head, (ws) => {
        this.wss.emit('connection', ws, request)
      })
    })
  }

  publish(message: Record<string, unknown>): void {
    if (this.clients.size === 0) return
    const payload = JSON.stringify(message)
    for (const client of [...this.clients]) {
      if (client.readyState !== WebSocket.OPEN) {
        this.clients.delete(client)
        continue
      }
      try {
        client.send(payload)
      } catch {
        this.clients.delete(client)
        try {
          client.close()
        } catch {
          // Ignore close failure.
        }
      }
    }
  }

  close(): void {
    for (const client of this.clients) {
      try {
        client.terminate()
      } catch {
        // Ignore terminate failure.
      }
    }
    this.clients.clear()
    try {
      this.wss.close()
    } catch {
      // Ignore close failure.
    }
  }
}
