/**
 * ACP 传输层工具
 *
 * 处理 claw 的传输协议（direction 包装），内部 JSON-RPC 合并由 logProcessor 完成。
 */

import { createLogProcessor } from '../../../backend/src/utils/logProcessor.js'

type AcpPacket = {
  direction?: unknown
  message?: unknown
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

/**
 * 创建 ACP 日志处理器
 *
 * 拆包 direction → 内部 JSON-RPC 喂给 logProcessor → 输出时打包 direction 回去。
 * 只处理 agentToClient 方向的消息，clientToAgent 直接透传。
 */
export function createAcpLogProcessor(): {
  onOutput: (fn: (packetStr: string) => void) => void
  input: (packetStr: string) => void
  flush: () => void
} {
  const logProc = createLogProcessor({ mode: 'acp' })
  const listeners: Array<(packetStr: string) => void> = []

  function emit(packetStr: string): void {
    for (const fn of listeners) fn(packetStr)
  }

  // logProcessor 输出的是内部 JSON-RPC，需要打包 direction
  logProc.onOutput((msg) => {
    emit(JSON.stringify({ direction: 'agentToClient', message: msg }))
  })

  return {
    onOutput(fn: (packetStr: string) => void): void {
      listeners.push(fn)
    },

    input(packetStr: string): void {
      let parsed: AcpPacket
      try {
        parsed = JSON.parse(packetStr) as AcpPacket
      } catch {
        logProc.flush()
        emit(packetStr)
        return
      }

      // 非 agentToClient 方向或非对象消息直接透传，同时先刷出已合并内容以保持顺序。
      if (
        parsed.direction !== 'agentToClient' ||
        !parsed.message ||
        typeof parsed.message !== 'object' ||
        Array.isArray(parsed.message)
      ) {
        logProc.flush()
        emit(packetStr)
        return
      }

      logProc.input(parsed.message as Record<string, any>)
    },

    flush(): void {
      logProc.flush()
    },
  }
}
