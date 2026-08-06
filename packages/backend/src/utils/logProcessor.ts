/**
 * LogProcessor — JSON-RPC 层合并处理器
 *
 * 只处理 JSON-RPC 消息内部的合并逻辑，不关心传输层（direction 等）。
 * input 接收解析后的 JSON-RPC 对象（如 {jsonrpc, method, params}）。
 * output 输出合并后的 JSON-RPC 对象，由上层包装传输层。
 *
 * 模式 'acp'：合并连续 session/update 中的 agent_thought_chunk 文本碎片。
 */

export interface LogProcessor {
  onOutput(fn: (msg: Record<string, any>) => void): void
  input(msg: Record<string, any>): void
  flush(): void
}

export function createLogProcessor(config: { mode: 'acp' }): LogProcessor {
  const listeners: Array<(msg: Record<string, any>) => void> = []
  let buf: Record<string, any> | null = null

  if (config.mode !== 'acp') {
    throw new Error(`Unsupported log processor mode: ${config.mode}`)
  }

  function emit(msg: Record<string, any>): void {
    for (const fn of listeners) fn(msg)
  }

  function flushBuf(): void {
    if (!buf) return
    emit(buf)
    buf = null
  }

  /**
   * 尝试将 msg 合并到缓冲中。
   * - 无缓冲时直接以 msg 结构初始化缓冲
   * - 同类型（sessionUpdate 相同）时合并 content.text
   * - 否则返回 false（调用方需先 flush 再透传）
   */
  function tryToBuffer(msg: Record<string, any>): boolean {
    if (msg?.method !== 'session/update') return false
    const params = isRecord(msg.params) ? msg.params : null
    const update = isRecord(params?.update) ? params.update : null
    const content = isRecord(update?.content) ? update.content : null
    if (
      (update?.sessionUpdate !== 'agent_thought_chunk' &&
        update?.sessionUpdate !== 'agent_message_chunk') ||
      content?.type !== 'text' ||
      typeof content.text !== 'string'
    ) {
      return false
    }

    if (!buf) {
      buf = {
        ...msg,
        params: {
          ...params,
          update: { ...update, content: { ...content, text: content.text } },
        },
      }
      return true
    }

    // 同类型（sessionUpdate 相同）→ 合并文本
    const bufParams = isRecord(buf.params) ? buf.params : null
    const bufUpdate = isRecord(bufParams?.update) ? bufParams.update : null
    const bufContent = isRecord(bufUpdate?.content) ? bufUpdate.content : null
    if (
      bufUpdate?.sessionUpdate === update.sessionUpdate &&
      bufContent?.type === 'text' &&
      typeof bufContent.text === 'string'
    ) {
      bufContent.text += content.text
      return true
    }

    return false
  }

  return {
    onOutput(fn: (msg: Record<string, any>) => void): void {
      listeners.push(fn)
    },

    input(msg: Record<string, any>): void {
      if (tryToBuffer(msg)) return
      flushBuf()
      emit(msg)
    },

    flush(): void {
      flushBuf()
    },
  }
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}
