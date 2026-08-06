import type { Socket } from 'socket.io'
import { agentManager } from '../../agent/index.js'
import { eventBus } from '../../event/eventBus.js'
import { answerExternalAgentAsk } from '../../kernel/externalAgentAsk.js'
import { processSessionCommand } from '../../storage/sessionManager.js'
import { resolveAsksAnswers } from '../../storage/store/agentLog.js'
import { clawMessage } from '../../types/index.js'

interface SocketAuth {
  userId: number
  tenantId: number
}

function parseAgentId(v: unknown): number {
  const n = parseInt(String(v), 10)
  return Number.isFinite(n) ? n : 0
}

export function handleNewSessionAction(input: {
  socket: Socket
  data: any
  requestId: string
  auth: SocketAuth
  logger: { debug: (data: unknown, msg: string) => void }
}): void {
  const agentId = parseAgentId(input.data?.agentId)
  const taskId = parseInt(String(input.data?.taskId ?? 0), 10) || 0
  const newCmd = processSessionCommand(
    '/new',
    input.auth.tenantId,
    input.auth.userId,
    agentId || 0,
    0
  )
  const newSessionId = newCmd.type === 'new' ? newCmd.sessionId : 0
  input.socket.emit('message', {
    id: input.requestId,
    type: 'newSessionSuccess',
    data: { sessionId: newSessionId },
  })
  input.logger.debug({ agentId, taskId, newSessionId }, 'New session started')
}

export function handleAnswerAskAction(input: {
  socket: Socket
  data: any
  requestId: string
  auth: SocketAuth
}): void {
  const agentId = parseAgentId(input.data?.agentId)
  const sessionId = parseInt(String(input.data?.sessionId ?? 0), 10) || 0
  const text = String(input.data?.text ?? '').trim()

  if (!text || sessionId <= 0) {
    input.socket.emit('message', {
      id: input.requestId,
      type: 'error',
      msg: 'answerAsk requires text and valid sessionId',
    })
    return
  }

  const agent =
    agentId === 0
      ? (agentManager.listAll().find((w) => w.roleName === 'supervisor') ??
        agentManager.listAll()[0])
      : agentManager.get(agentId)
  if (!agent) {
    input.socket.emit('message', {
      id: input.requestId,
      type: 'error',
      msg: `Agent ${agentId} not found`,
    })
    return
  }

  const agentIdNum = agentId || agent.id || 0
  input.socket.emit('message', {
    id: input.requestId,
    type: 'answerAskSuccess',
    data: { sessionId },
  })

  // 外部 agent 反问：优先匹配挂起的反问注册表，命中则直接回传给外部执行器，不触发新 turn
  const askMsgId = String(input.data?.msgId ?? '').trim()
  if (
    askMsgId &&
    answerExternalAgentAsk(agentIdNum, sessionId, askMsgId, text)
  ) {
    return
  }

  void resolveAsksAnswers(
    sessionId,
    agentIdNum,
    text,
    input.auth.tenantId,
    input.auth.userId
  )

  eventBus.emit('claw:message:incoming', {
    agentId: agentIdNum,
    chatId: 0,
    content: clawMessage.text(text),
    userId: input.auth.userId,
    messageId: 0,
    timestamp: new Date(),
    source: 'ask_response',
    sessionId,
    channelId: 0,
  })
}
