/**
 * WebSocket service entry point
 * The common base class and auth logic are in base.ts (re-exported through this file).
 */
import { SystemWebsocketService } from './system.js'

export { BaseWebsocketService } from './base.js'

const APP_TYPE = process.env.APP_TYPE || ''

class WebSocketService {
  private system = new SystemWebsocketService()
  private clawWs: any = null

  async initialize(httpServer: any): Promise<void> {
    this.system.initialize(httpServer)

    if (!APP_TYPE || APP_TYPE === 'claw') {
      const { useClawWebSocket, initClawSystemEvents } =
        await import('../../../backend-claw/src/index.js')
      this.clawWs = useClawWebSocket()
      this.clawWs.agent.initialize(httpServer)
      this.clawWs.workspaceHost.initialize(httpServer)
      initClawSystemEvents(this.system)
    }
  }

  /** Returns aggregated connection statistics. */
  getStats() {
    return {
      ...(this.clawWs
        ? {
            ...this.clawWs.agent.getStats(),
            ...this.clawWs.workspaceHost.getStats(),
            ...this.clawWs.workflow.getStats(),
          }
        : {}),
      ...this.system.getStats(),
    }
  }

  /** Broadcast an event to all authenticated system WebSocket clients. */
  broadcastSystemEvent(name: string, data?: Record<string, unknown>): void {
    this.system.broadcastEvent(name, data)
  }

}

export const wsService = new WebSocketService()
