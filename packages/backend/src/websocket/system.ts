/**
 * System WebSocket Service
 * Path: /api/websocket/system
 *
 * 前台管理界面的实时事件推送通道。前台连接后发送 auth，认证成功后
 * 即可接收后台触发的系统事件推送。
 *
 * 协议（socket.io message 事件）：
 *
 *   Client → Server:
 *     { type: 'auth',  data: { token } }        认证
 *     { type: 'subscribe', data: { event: 'foo:bar:*' } }
 *     { type: 'unsubscribe', data: { event: 'foo:bar:*' } }
 *     { type: 'subscribe', data: { channel, topic?, params? } }
 *     { type: 'unsubscribe', data: { channel, topic?, params? } }
 *
 *   Server → Client:
 *     { type: 'authSuccess', data: { userId } }
 *     { type: 'event', data: { name: 'Connector:Updated', connectorId } }
 *     { type: 'event', data: { name: 'Connector:ExecutorsUpdated', connectorId } }
 */

import { type Socket, Server } from 'socket.io'
import { generateId } from '../utils/utils.js'
import { BaseWebsocketService } from './base.js'

// 服务进程启动时生成唯一会话 ID，用于前端检测服务器重启
const SERVER_SESSION_ID = generateId()
// 服务启动时间戳，用于前端检测服务器重启
const SERVER_STARTUP_TIME = Date.now()
const EVENT_PATTERN_KEY = 'systemEventPatterns'

export function matchSystemEventName(
  pattern: string,
  eventName: string
): boolean {
  if (!pattern) return false
  if (pattern === '*') return true
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  const regexp = new RegExp(`^${escaped.replace(/\*/g, '.*')}$`)
  return regexp.test(eventName)
}

export interface SystemWsChannelContext {
  socket: Socket
  requestId: string
  userId: number
  tenantId: number
  channel: string
  topic: string
  params?: Record<string, unknown>
  send: (type: string, data?: Record<string, unknown>) => void
  sendEvent: (name: string, data?: Record<string, unknown>) => void
}

export interface SystemWsChannel {
  name: string
  onSubscribe?: (ctx: SystemWsChannelContext) => void | Promise<void>
  onUnsubscribe?: (ctx: SystemWsChannelContext) => void | Promise<void>
}

export class SystemWebsocketService extends BaseWebsocketService {
  private io!: Server
  private channels = new Map<string, SystemWsChannel>()

  constructor() {
    super('system')
  }

  initialize(httpServer: any): void {
    this.io = this.createServer(
      httpServer,
      '/api/websocket/system',
      this.handleConnection
    )
    this.logger.info('SystemWebSocket initialized at /api/websocket/system')
  }

  registerChannel(channel: SystemWsChannel): void {
    this.channels.set(channel.name, channel)
  }

  broadcastEvent(name: string, data?: Record<string, unknown>): void {
    const msg = {
      id: generateId(),
      type: 'event',
      data: { name, ...data },
    }
    for (const socket of this.io.sockets.sockets.values()) {
      if (!socket.rooms.has('authenticated')) continue
      if (!this.socketSubscribedEvent(socket, name)) continue
      socket.emit('message', msg)
    }
  }

  emitToTopic(
    channel: string,
    topic: string,
    name: string,
    data?: Record<string, unknown>
  ): void {
    this.io.to(this.getRoom(channel, topic)).emit('message', {
      id: generateId(),
      type: 'event',
      data: { name, channel, topic, ...data },
    })
  }

  private handleConnection = (socket: Socket): void => {
    this.trackConnection(socket.id)
    this.logger.debug({ socketId: socket.id }, 'system_client_connected')

    socket.on('message', async (msg: any) => {
      try {
        const { id, type, data } = msg ?? {}
        if (type === 'auth') {
          await this.handleAuth(socket, data?.token, id, (_userId, sock) => {
            sock.join('authenticated')
            sock.emit('message', {
              id: generateId(),
              type: 'event',
              data: {
                name: 'system:server_session',
                sessionId: SERVER_SESSION_ID,
                startupTime: SERVER_STARTUP_TIME,
              },
            })
          })
          return
        }
        if (type === 'authRefresh') {
          await this.handleAuthRefresh(socket, id)
          return
        }
        if (type === 'locale') {
          this.handleLocale(socket, data, id)
          return
        }
        if (!socket.data.authenticated) {
          this.sendError(socket, id, 'Unauthenticated')
          return
        }
        if (type === 'subscribe') {
          await this.handleSubscribe(socket, id, data)
          return
        }
        if (type === 'unsubscribe') {
          await this.handleUnsubscribe(socket, id, data)
          return
        }
      } catch (err) {
        this.logger.error({ err }, 'system_ws_error')
        socket.emit('message', {
          id: generateId(),
          type: 'error',
          msg: String(err),
        })
      }
    })

    socket.on('disconnect', () => {
      this.untrackConnection(socket.id)
      this.logger.debug({ socketId: socket.id }, 'system_client_disconnected')
    })
  }

  private async handleSubscribe(
    socket: Socket,
    requestId: string,
    data: any
  ): Promise<void> {
    const eventPattern = this.getEventPattern(data)
    if (eventPattern) {
      this.subscribeEvent(socket, eventPattern)
      socket.emit('message', {
        id: requestId,
        type: 'subscribeSuccess',
        data: { event: eventPattern },
      })
      return
    }

    const channelName = String(data?.channel ?? '')
    const channel = this.channels.get(channelName)
    if (!channel) {
      this.sendError(socket, requestId, `Unknown channel: ${channelName}`)
      return
    }
    const topic = String(data?.topic ?? this.createTopic(data?.params))
    if (!topic) {
      this.sendError(socket, requestId, 'Topic is required')
      return
    }
    socket.join(this.getRoom(channelName, topic))
    await channel.onSubscribe?.(
      this.createChannelContext(socket, requestId, channelName, topic, data)
    )
    socket.emit('message', {
      id: requestId,
      type: 'subscribeSuccess',
      data: { channel: channelName, topic },
    })
  }

  private async handleUnsubscribe(
    socket: Socket,
    requestId: string,
    data: any
  ): Promise<void> {
    const eventPattern = this.getEventPattern(data)
    if (eventPattern) {
      this.unsubscribeEvent(socket, eventPattern)
      return
    }

    const channelName = String(data?.channel ?? '')
    const channel = this.channels.get(channelName)
    if (!channel) return
    const topic = String(data?.topic ?? this.createTopic(data?.params))
    if (!topic) return
    socket.leave(this.getRoom(channelName, topic))
    await channel.onUnsubscribe?.(
      this.createChannelContext(socket, requestId, channelName, topic, data)
    )
  }

  private createChannelContext(
    socket: Socket,
    requestId: string,
    channel: string,
    topic: string,
    data: any
  ): SystemWsChannelContext {
    return {
      socket,
      requestId,
      userId: Number(socket.data.userId),
      tenantId: Number(socket.data.tenantId),
      channel,
      topic,
      params: data?.params,
      send: (type, payload) => {
        socket.emit('message', {
          id: requestId || generateId(),
          type,
          data: payload ?? {},
        })
      },
      sendEvent: (name, payload) => {
        socket.emit('message', {
          id: generateId(),
          type: 'event',
          data: { name, channel, topic, ...(payload ?? {}) },
        })
      },
    }
  }

  private getRoom(channel: string, topic: string): string {
    return `channel:${channel}:${topic}`
  }

  private createTopic(params: any): string {
    if (!params || typeof params !== 'object') return ''
    if (params.logId) return `log:${Number(params.logId)}`
    if (params.taskId) return `task:${Number(params.taskId)}`
    if (params.sessionId) return `session:${String(params.sessionId)}`
    return ''
  }

  private getEventPattern(data: any): string {
    const pattern = data?.event ?? data?.pattern ?? data?.name
    return typeof pattern === 'string' ? pattern.trim() : ''
  }

  private getEventPatterns(socket: Socket): Set<string> {
    if (!(socket.data[EVENT_PATTERN_KEY] instanceof Set)) {
      socket.data[EVENT_PATTERN_KEY] = new Set<string>()
    }
    return socket.data[EVENT_PATTERN_KEY]
  }

  private subscribeEvent(socket: Socket, pattern: string): void {
    this.getEventPatterns(socket).add(pattern)
  }

  private unsubscribeEvent(socket: Socket, pattern: string): void {
    this.getEventPatterns(socket).delete(pattern)
  }

  private socketSubscribedEvent(socket: Socket, eventName: string): boolean {
    const patterns = this.getEventPatterns(socket)
    for (const pattern of patterns) {
      if (matchSystemEventName(pattern, eventName)) return true
    }
    return false
  }

  getStats(): Record<string, any> {
    return { system: this.connections.size }
  }
}
