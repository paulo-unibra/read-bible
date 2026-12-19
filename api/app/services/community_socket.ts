import type { Server } from 'node:http'
import { Secret } from '@adonisjs/core/helpers'
import { WebSocket, WebSocketServer } from 'ws'
import User from '#models/user'

type Peer = { userId: number; token: string }
const peers = new Map<WebSocket, Peer>()

async function authenticate(token: string) {
  const access = await User.accessTokens.verify(new Secret(token)).catch(() => null)
  return access && !access.isExpired() ? Number(access.tokenableId) : null
}

export function attachCommunitySocket(server: Server) {
  const sockets = new WebSocketServer({ server, path: '/community/ws', maxPayload: 2048 })
  const alive = new WeakSet<WebSocket>()
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!alive.delete(socket)) socket.terminate()
      else if (socket.readyState === WebSocket.OPEN) socket.ping()
    }
  }, 25000)
  heartbeat.unref()
  sockets.on('connection', (socket) => {
    alive.add(socket)
    socket.on('pong', () => alive.add(socket))
    const timer = setTimeout(() => socket.close(1008, 'Authentication required'), 5000)
    socket.on('error', () => socket.terminate())
    socket.once('close', () => {
      clearTimeout(timer)
      peers.delete(socket)
    })
    socket.once('message', async (message, binary) => {
      try {
        const payload = !binary && JSON.parse(message.toString())
        const token = payload?.token
        const userId = typeof token === 'string' && token.length <= 1024 ? await authenticate(token) : null
        if (socket.readyState !== WebSocket.OPEN) return
        if (!userId) return socket.close(1008, 'Invalid session')
        clearTimeout(timer)
        peers.set(socket, { userId, token })
        socket.send(JSON.stringify({ type: 'ready' }))
      } catch {
        socket.close(1008, 'Invalid session')
      }
    })
  })
  return () => {
    clearInterval(heartbeat)
    for (const socket of sockets.clients) socket.terminate()
    sockets.close()
  }
}

export function notifyCommunityChange(userId: number, score: boolean) {
  for (const [socket, peer] of peers) {
    if (peer.userId !== userId || socket.readyState !== WebSocket.OPEN) continue
    void authenticate(peer.token).then((id) => {
      if (socket.readyState !== WebSocket.OPEN) return
      if (id !== userId) return socket.close(1008, 'Invalid session')
      socket.send(JSON.stringify({ type: 'community-change', score }))
    })
  }
}
