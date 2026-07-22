import { systemWs } from '@/utils/system'

export interface FlowEvent {
  type:
    | 'nodeStart'
    | 'nodeStatusChange'
    | 'nodeFinish'
    | 'workflowStatusChange'
    | 'workflowFinish'
    | 'workflowLog'
  logId?: number
  nodeId?: string
  nodeTitle?: string
  status?: string
  statusMsg?: string
  result?: any
  outputs?: any
  success?: boolean
  errors?: any
  results?: any
  error?: string
  nodeData?: any
  runInputs?: any
  level?: string
  message?: string
  content?: string
}

type EventHandler = (event: FlowEvent) => void

const handlers = new Map<string, Set<EventHandler>>()
const subCount = new Map<number, number>()
let systemEventBound = false

function dispatch(event: FlowEvent) {
  handlers.get(String(event.logId ?? ''))?.forEach((handler) => handler(event))
  handlers.get('*')?.forEach((handler) => handler(event))
}

function bindSystemEvent() {
  if (systemEventBound) return
  systemEventBound = true
  systemWs.on('claw:workflow:event', (data) => {
    dispatch(data as unknown as FlowEvent)
  })
}

export function useWorkflowWs(token?: string) {
  if (token) systemWs.connect(token)
  bindSystemEvent()

  function subscribe(logId: number) {
    const count = subCount.get(logId) ?? 0
    subCount.set(logId, count + 1)
    if (count === 0) {
      systemWs.subscribe('claw.workflow', { logId })
    }
  }

  function unsubscribe(logId: number) {
    const count = subCount.get(logId) ?? 0
    if (count <= 1) {
      subCount.delete(logId)
      systemWs.unsubscribe('claw.workflow', { logId })
    } else {
      subCount.set(logId, count - 1)
    }
  }

  function onEvent(logId: number | '*', handler: EventHandler): () => void {
    const key = String(logId)
    if (!handlers.has(key)) handlers.set(key, new Set())
    handlers.get(key)!.add(handler)
    return () => handlers.get(key)?.delete(handler)
  }

  return { subscribe, unsubscribe, onEvent }
}
