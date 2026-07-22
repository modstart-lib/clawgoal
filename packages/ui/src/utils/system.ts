/**
 * System WebSocket 工具
 * 连接后台 /api/websocket/system，接收系统级事件推送（如 Connector 状态变更）。
 *
 * 用法：
 *   import { systemWs } from '@/utils/system'
 *   // 在 App.vue 或路由守卫中初始化
 *   systemWs.connect(token)
 *   // 监听事件（命名格式：xxx:aaaBbb:cccDdd）
 *   systemWs.on('ops:machine:remoteStatusChanged', (data) => { ... })
 *   systemWs.off('ops:machine:remoteStatusChanged', handler)
 *   // 支持通配符订阅
 *   systemWs.on('ops:workflow:*', (data) => { ... })
 */

import { io, type Socket } from 'socket.io-client'
import { ref } from 'vue'
import { resolveApiPath } from '../api/base'
import { generateId } from '../utils/utils'

type EventHandler = (data: Record<string, unknown>) => void

export type WsStatus = 'connected' | 'connecting' | 'disconnected'

interface WsSubscription {
  channel: string
  topic: string
  params?: Record<string, unknown>
}

class SystemWebSocket {
  private socket: Socket | null = null
  private listeners = new Map<string, Set<EventHandler>>()
  private throttledHandlers = new Map<string, Map<EventHandler, EventHandler>>()
  private subscriptions = new Map<string, WsSubscription>()
  private eventSubCount = new Map<string, number>()
  private _startupTime: number | null = null

  readonly status = ref<WsStatus>('disconnected')

  private sendLocale(): void {
    const locale = localStorage.getItem('locale') || 'zh-CN'
    this.socket?.emit('message', {
      id: generateId(),
      type: 'locale',
      data: { locale },
    })
  }

  connect(token: string): void {
    if (this.socket) return

    this.status.value = 'connecting'
    const baseUrl = window.location.origin
    this.socket = io(baseUrl, {
      path: resolveApiPath('/websocket/system'),
      transports: ['websocket', 'polling'],
    })

    this.socket.on('connect', () => {
      const wasDisconnected = this.status.value !== 'connected'
      this.status.value = 'connected'
      this.socket?.emit('message', {
        id: generateId(),
        type: 'auth',
        data: { token },
      })
      this.sendLocale()
      if (wasDisconnected) this._dispatch('system:reconnect', {})
    })

    this.socket.on('message', (msg: { type: string; data?: any }) => {
      if (msg?.type === 'authSuccess') {
        this.restoreSubscriptions()
        return
      }
      if (msg?.type === 'event' && msg.data?.name === 'system:server_session') {
        const startupTime = msg.data.startupTime as number
        if (this._startupTime && this._startupTime !== startupTime) {
          // 服务器已重启，派发事件通知 UI 层弹窗提示用户
          this._dispatch('system:serverRestarted', { startupTime })
          return
        }
        this._startupTime = startupTime
        return
      }
      if (msg?.type === 'event' && msg.data?.name) {
        this._dispatch(msg.data.name, msg.data)
      }
    })

    this.socket.on('disconnect', () => {
      this.status.value = 'disconnected'
      // socket.io 会自动重连
    })

    this.socket.on('connect_error', () => {
      this.status.value = 'disconnected'
    })
  }

  disconnect(): void {
    this.socket?.disconnect()
    this.socket = null
  }

  subscribe(
    channel: string,
    params?: Record<string, unknown>,
    topic = this.createTopic(params)
  ): void {
    if (!topic) return
    const key = `${channel}:${topic}`
    this.subscriptions.set(key, { channel, topic, params })
    this.emitMessage('subscribe', { channel, topic, params })
  }

  subscribeEvent(event: string): void {
    if (!event || event === 'system:reconnect') return
    const count = this.eventSubCount.get(event) ?? 0
    this.eventSubCount.set(event, count + 1)
    if (count === 0) {
      this.emitMessage('subscribe', { event })
    }
  }

  unsubscribe(
    channel: string,
    params?: Record<string, unknown>,
    topic = this.createTopic(params)
  ): void {
    if (!topic) return
    const key = `${channel}:${topic}`
    this.subscriptions.delete(key)
    this.emitMessage('unsubscribe', { channel, topic, params })
  }

  unsubscribeEvent(event: string): void {
    if (!event || event === 'system:reconnect') return
    const count = this.eventSubCount.get(event) ?? 0
    if (count <= 1) {
      this.eventSubCount.delete(event)
      this.emitMessage('unsubscribe', { event })
      return
    }
    this.eventSubCount.set(event, count - 1)
  }

  on(eventName: string, handler: EventHandler): void {
    if (!this.listeners.has(eventName)) {
      this.listeners.set(eventName, new Set())
    }
    const handlers = this.listeners.get(eventName)!
    if (handlers.has(handler)) return
    handlers.add(handler)
    this.subscribeEvent(eventName)
  }

  off(eventName: string, handler: EventHandler): void {
    const handlers = this.listeners.get(eventName)
    if (!handlers?.delete(handler)) return
    if (handlers.size === 0) this.listeners.delete(eventName)
    this.unsubscribeEvent(eventName)
  }

  // 注册限流事件处理器，同一事件在 delay 毫秒内最多触发一次
  onThrottle(eventName: string, handler: EventHandler, delay = 1000): void {
    if (!this.throttledHandlers.has(eventName)) {
      this.throttledHandlers.set(eventName, new Map())
    }
    const map = this.throttledHandlers.get(eventName)!
    if (map.has(handler)) return
    let lastRun = 0
    const throttled: EventHandler = (data) => {
      const now = Date.now()
      if (now - lastRun >= delay) {
        lastRun = now
        handler(data)
      }
    }
    map.set(handler, throttled)
    this.on(eventName, throttled)
  }

  offThrottle(eventName: string, handler: EventHandler): void {
    const map = this.throttledHandlers.get(eventName)
    if (!map) return
    const throttled = map.get(handler)
    if (!throttled) return
    this.off(eventName, throttled)
    map.delete(handler)
  }

  private _dispatch(eventName: string, data: Record<string, unknown>): void {
    for (const [pattern, handlers] of this.listeners.entries()) {
      if (!this.matchEventName(pattern, eventName)) continue
      for (const handler of handlers) {
        try {
          handler(data)
        } catch {
          /* ignore */
        }
      }
    }
  }

  private restoreSubscriptions(): void {
    for (const sub of this.subscriptions.values()) {
      this.emitMessage('subscribe', sub as unknown as Record<string, unknown>)
    }
    for (const event of this.eventSubCount.keys()) {
      this.emitMessage('subscribe', { event })
    }
  }

  private emitMessage(type: string, data: Record<string, unknown>): void {
    if (!this.socket?.connected) return
    this.socket?.emit('message', {
      id: generateId(),
      type,
      data,
    })
  }

  private createTopic(params?: Record<string, unknown>): string {
    if (!params) return ''
    if (params.logId) return `log:${Number(params.logId)}`
    if (params.taskId) return `task:${Number(params.taskId)}`
    if (params.sessionId) return `session:${String(params.sessionId)}`
    return ''
  }

  private matchEventName(pattern: string, eventName: string): boolean {
    if (pattern === eventName || pattern === '*') return true
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`^${escaped.replace(/\*/g, '.*')}$`).test(eventName)
  }
}

export const systemWs = new SystemWebSocket()
