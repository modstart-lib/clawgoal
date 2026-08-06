/**
 * ACP 日志处理器
 *
 * 这里只合并流式文本碎片；非流式 ACP 包由 controller 原样传给后端存储。
 */

/** 流式缓冲刷出阈值（字符数），参考 agent-team 实现 */
const STREAM_FLUSH_CHAR_LIMIT = 2000

/** 客户端输出的统一日志包格式（合法 JSON，服务端直接存储） */
export interface AcpLogPacket {
  /** 日志类型 */
  type:
    | 'jsonrpc'
    | 'thought'
    | 'output'
    | 'prompt'
    | 'model'
    | 'operation'
    | 'raw'
  /** ISO 时间戳 */
  ts: string
  /** JSON-RPC 传输方向（type=jsonrpc 时有值） */
  direction?: 'clientToAgent' | 'agentToClient'
  /** 原始 JSON-RPC 消息对象（type=jsonrpc 时有值） */
  message?: unknown
  /** 文本内容（type=thought/output/prompt/model 时有值） */
  text?: string
  /** 操作摘要（type=operation 时有值） */
  operation?: {
    kind: 'start' | 'end'
    type: 'fileRead' | 'fileWrite' | 'command' | 'other'
    title: string
    path?: string
    command?: string
    success?: boolean
  }
  /** 日志级别 */
  level?: string
  /** 输出来源 */
  source?: string
}

export function acpToolOperationFromPacket(packet: unknown): {
  type: 'start' | 'end'
  kind?: string
  title: string
  path?: string
  command?: string
  success?: boolean
} | null {
  const p = packet as { message?: Record<string, any> } | null
  const m = p?.message
  if (!m || m['jsonrpc'] !== '2.0') return null
  if (m['method'] !== 'session/update') return null
  const params = m['params'] as Record<string, any> | undefined
  const update = params?.['update'] as Record<string, any> | undefined
  if (
    !update ||
    (update['sessionUpdate'] !== 'tool_call' &&
      update['sessionUpdate'] !== 'tool_call_update')
  ) {
    return null
  }

  const status = String(update['status'] ?? '')
  const type =
    status === 'pending' || status === 'in_progress'
      ? 'start'
      : status === 'completed' || status === 'failed'
        ? 'end'
        : null
  if (!type) return null

  const rawInput =
    update['rawInput'] && typeof update['rawInput'] === 'object'
      ? (update['rawInput'] as Record<string, unknown>)
      : {}
  const locations = Array.isArray(update['locations'])
    ? (update['locations'] as Array<{ path?: string }>)
    : []
  const pathValue =
    locations[0]?.path ??
    (typeof rawInput['path'] === 'string' ? rawInput['path'] : undefined) ??
    (typeof rawInput['filePath'] === 'string'
      ? rawInput['filePath']
      : undefined)
  const command =
    typeof rawInput['command'] === 'string' ? rawInput['command'] : undefined
  const title =
    typeof update['title'] === 'string' && update['title']
      ? update['title']
      : command || pathValue || String(update['kind'] ?? 'tool')
  return {
    type,
    kind: typeof update['kind'] === 'string' ? update['kind'] : undefined,
    title,
    path: pathValue,
    command,
    success: type === 'end' ? status === 'completed' : undefined,
  }
}

/** 将 ACP kind 映射为操作类型 */
export function acpOperationTypeFromKind(
  kind?: string
): 'fileRead' | 'fileWrite' | 'command' | 'other' {
  if (kind === 'read') return 'fileRead'
  if (kind === 'edit' || kind === 'write') return 'fileWrite'
  if (kind === 'execute' || kind === 'run') return 'command'
  return 'other'
}

/** 从 ACP session/update 消息里提取流式文本（thought / message chunk） */
function extractChunkText(
  message: Record<string, any>
): { kind: 'thought' | 'output'; text: string } | null {
  if (message['method'] !== 'session/update') return null
  const update = message['params']?.update as Record<string, any> | undefined
  if (!update) return null
  const su = update['sessionUpdate']
  if (su !== 'agent_thought_chunk' && su !== 'agent_message_chunk') return null
  const content = update['content'] as Record<string, any> | undefined
  if (content?.['type'] !== 'text' || typeof content['text'] !== 'string')
    return null
  return {
    kind: su === 'agent_thought_chunk' ? 'thought' : 'output',
    text: content['text'],
  }
}

function parseAcpJsonRpcMessage(msg: {
  content?: string
  acpJsonRpc?: { direction: string; message: unknown }
}): Record<string, any> | null {
  if (msg.acpJsonRpc?.message && typeof msg.acpJsonRpc.message === 'object') {
    return msg.acpJsonRpc.message as Record<string, any>
  }
  if (!msg.content) return null
  try {
    const parsed = JSON.parse(msg.content) as {
      message?: Record<string, any>
    }
    return parsed.message ?? null
  } catch {
    return null
  }
}

export function isAcpStreamProgressMessage(msg: {
  contentType?: string
  content?: string
  acpJsonRpc?: { direction: string; message: unknown }
  stageEvent?: {
    type: 'start' | 'end'
    kind?: string
    title: string
    path?: string
    command?: string
    success?: boolean
  }
}): boolean {
  if (msg.stageEvent) return true
  if (msg.contentType === 'think') return true
  if (!msg.contentType)
    return typeof msg.content === 'string' && msg.content.length > 0
  if (msg.contentType !== 'acpJsonRpc') return false
  const message = parseAcpJsonRpcMessage(msg)
  return !!message && !!extractChunkText(message)
}

export interface AcpLogProcessor {
  /** 注册输出回调，收到合并后的合法 JSON 日志包 */
  onOutput(fn: (packet: AcpLogPacket) => void): void
  /** 输入一条原始进度消息 */
  input(msg: {
    contentType?: string
    content?: string
    level?: string
    source?: string
    acpJsonRpc?: { direction: string; message: unknown }
    stageEvent?: {
      type: 'start' | 'end'
      kind?: string
      title: string
      path?: string
      command?: string
      success?: boolean
    }
  }): void
  /** 刷出所有缓冲 */
  flush(): void
}

/**
 * 创建 ACP 日志处理器。
 *
 * 职责：把 Agent工具的原始流式进度消息合并为可读日志包。
 */
export function createAcpLogProcessor(): AcpLogProcessor {
  const listeners: Array<(packet: AcpLogPacket) => void> = []
  let thoughtBuf = ''
  let outputBuf = ''

  function emit(packet: AcpLogPacket): void {
    for (const fn of listeners) fn(packet)
  }

  function nowTs(): string {
    return new Date().toISOString()
  }

  function flushThought(): void {
    if (!thoughtBuf.trim()) {
      thoughtBuf = ''
      return
    }
    emit({ type: 'thought', ts: nowTs(), text: thoughtBuf })
    thoughtBuf = ''
  }

  function flushOutput(): void {
    if (!outputBuf.trim()) {
      outputBuf = ''
      return
    }
    emit({ type: 'output', ts: nowTs(), text: outputBuf })
    outputBuf = ''
  }

  function flushAll(): void {
    flushThought()
    flushOutput()
  }

  return {
    onOutput(fn: (packet: AcpLogPacket) => void): void {
      listeners.push(fn)
    },

    input(msg): void {
      if (!msg) return

      // ── 客户端侧工具阶段事件（如 createTerminal/read/write） ─────────────
      if (msg.stageEvent) {
        flushAll()
        emit({
          type: 'operation',
          ts: nowTs(),
          operation: {
            kind: msg.stageEvent.type,
            type: acpOperationTypeFromKind(msg.stageEvent.kind),
            title: msg.stageEvent.title,
            path: msg.stageEvent.path,
            command: msg.stageEvent.command,
            success: msg.stageEvent.success,
          },
          level: msg.level,
          source: msg.source,
        })
        return
      }

      // ── ACP JSON-RPC 流式文本包 ───────────────────────────────────────
      if (msg.contentType === 'acpJsonRpc') {
        const message = parseAcpJsonRpcMessage(msg)
        if (!message) return

        const chunk = extractChunkText(message)
        if (chunk) {
          if (chunk.kind === 'thought') {
            flushOutput()
            thoughtBuf += chunk.text
            if (thoughtBuf.length >= STREAM_FLUSH_CHAR_LIMIT) flushThought()
          } else {
            flushThought()
            outputBuf += chunk.text
            if (outputBuf.length >= STREAM_FLUSH_CHAR_LIMIT) flushOutput()
          }
          return
        }
        flushAll()
        return
      }

      // ── 思考流 ────────────────────────────────────────────────────────
      if (msg.contentType === 'think') {
        flushOutput()
        thoughtBuf += msg.content ?? ''
        if (thoughtBuf.length >= STREAM_FLUSH_CHAR_LIMIT) flushThought()
        return
      }

      // ── 普通输出流：累积 ──────────────────────────────────────────────
      if (msg.contentType) {
        flushAll()
        return
      }
      flushThought()
      outputBuf += msg.content ?? ''
      if (outputBuf.length >= STREAM_FLUSH_CHAR_LIMIT) flushOutput()
    },

    flush(): void {
      flushAll()
    },
  }
}
