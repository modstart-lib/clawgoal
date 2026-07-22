/**
 * Core Event Bus — generic typed event bus.
 *
 * Module-specific events should be defined in each module's own
 * eventBus.ts, creating a typed instance with `new EventBus<ModuleEventMap>()`.
 */

// ─── Event Bus implementation ──────────────────────────────────────

type EventMap = Record<string, any[]>

interface ListenerEntry {
  fn: (...args: any[]) => void | Promise<void>
  once: boolean
}

export class EventBus<T extends EventMap = EventMap> {
  private listenerMap = new Map<string, ListenerEntry[]>()
  private queue: Array<{ key: string; args: any[]; resolve: () => void }> = []
  private processing = false

  /**
   * Emit an event — enqueues it and waits for all listeners to finish in registration order
   */
  async emit<K extends keyof T>(event: K, ...args: T[K]): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      this.queue.push({
        key: event as string,
        args,
        resolve: () => resolve(true),
      })
      void this.processQueue()
    })
  }

  private async processQueue(): Promise<void> {
    if (this.processing) return
    this.processing = true
    while (this.queue.length > 0) {
      const item = this.queue.shift()!
      await this.dispatchEvent(item.key, item.args)
      item.resolve()
    }
    this.processing = false
  }

  private async dispatchEvent(key: string, args: any[]): Promise<void> {
    const entries = this.listenerMap.get(key)
    if (!entries || entries.length === 0) return
    const toInvoke = [...entries]
    this.listenerMap.set(
      key,
      entries.filter((e) => !e.once)
    )
    for (const entry of toInvoke) {
      try {
        await entry.fn(...args)
      } catch (_) {
        // Silently swallow listener errors
      }
    }
  }

  on<K extends keyof T>(
    event: K,
    listener: (...args: T[K]) => void | Promise<void>
  ): this {
    this.registerListener(event as string, listener as any, false)
    return this
  }

  once<K extends keyof T>(
    event: K,
    listener: (...args: T[K]) => void | Promise<void>
  ): this {
    this.registerListener(event as string, listener as any, true)
    return this
  }

  off<K extends keyof T>(
    event: K,
    listener: (...args: T[K]) => void | Promise<void>
  ): this {
    const entries = this.listenerMap.get(event as string)
    if (entries) {
      this.listenerMap.set(
        event as string,
        entries.filter((e) => e.fn !== listener)
      )
    }
    return this
  }

  private registerListener(
    key: string,
    fn: (...args: any[]) => void | Promise<void>,
    once: boolean
  ): void {
    if (!this.listenerMap.has(key)) {
      this.listenerMap.set(key, [])
    }
    this.listenerMap.get(key)!.push({ fn, once })
  }
}

// ─── Core events ───────────────────────────────────────────────────

export interface LoginSuccessEvent {
  userId: number
  username: string
  token: string
}

export interface LoginFailureEvent {
  username: string
  reason: string
}

interface CoreEventMap {
  'login:success': [LoginSuccessEvent]
  'login:failure': [LoginFailureEvent]
}

/** Core event bus instance — always available */
export const eventBus = new EventBus<CoreEventMap>()
