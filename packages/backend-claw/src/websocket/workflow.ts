import { generateId } from '../../../backend/src/utils/utils.js'
import { BaseWebsocketService } from '../../../backend/src/websocket/base.js'
import type { SystemWebsocketService } from '../../../backend/src/websocket/system.js'
import type { FlowEvent } from '../../../backend/src/workflow/runner.js'

export class ClawWorkflowWebsocketService extends BaseWebsocketService {
  private eventBuffer = new Map<number, object[]>()
  private system: SystemWebsocketService | null = null

  constructor() {
    super('clawWorkflow')
  }

  initialize(httpServer: any): void {
    void httpServer
  }

  registerSystem(system: SystemWebsocketService): void {
    this.system = system
    system.registerChannel({
      name: 'claw.workflow',
      onSubscribe: ({ socket, params }) => {
        const logId = Number(params?.logId)
        if (!logId) return
        const buffered = this.eventBuffer.get(logId) || []
        for (const bufferedMsg of buffered) {
          socket.emit('message', bufferedMsg)
        }
      },
    })
  }

  emitToLog(logId: number, event: FlowEvent | Record<string, unknown>): void {
    const msg = {
      id: generateId(),
      type: 'event',
      data: {
        name: 'claw:workflow:event',
        channel: 'claw.workflow',
        topic: `log:${logId}`,
        ...event,
        logId,
      },
    }
    if (!this.eventBuffer.has(logId)) {
      this.eventBuffer.set(logId, [])
      setTimeout(() => this.eventBuffer.delete(logId), 30_000)
    }
    const buf = this.eventBuffer.get(logId)!
    buf.push(msg)
    if (buf.length > 500) buf.shift()
    this.system?.emitToTopic(
      'claw.workflow',
      `log:${logId}`,
      'claw:workflow:event',
      {
        ...(event as Record<string, unknown>),
        logId,
      }
    )
  }

  getStats() {
    return { claw_workflow_connections: 0 }
  }
}

let _workflowWs: ClawWorkflowWebsocketService | null = null

export function useClawWorkflowWebSocket(): ClawWorkflowWebsocketService {
  if (!_workflowWs) _workflowWs = new ClawWorkflowWebsocketService()
  return _workflowWs
}
