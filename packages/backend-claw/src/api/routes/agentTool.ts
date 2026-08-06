/**
 * AgentTool API routes
 *
 * Routes:
 *   POST /claw/agentTool/getLogs — 通过 toolCallId 获取工具调用日志（结构化）
 */
import { Router, type IRouter } from 'express'
import type { AuthRequest } from '../../../../backend/src/api/middlewares/auth.js'
import { ResponseCodes } from '../../../../backend/src/api/types/constants.js'
import { apiHandler } from '../../../../backend/src/utils/api.js'
import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import { error, success } from '../../../../backend/src/utils/response.js'
import { useI18n } from '../../locale/index.js'
import { clawDb } from '../../storage/store/index.js'

const router: IRouter = Router()

export interface ToolLogItem {
  type: 'text' | 'action' | 'jsonrpc'
  /** 动作标题（type=action 时有值，如"读取文件"、"写入文件"） */
  title?: string
  /** 内容文本 */
  content: string
  /** 动作状态（type=action 时有值） */
  status?: 'running' | 'success' | 'error'
  direction?: 'clientToAgent' | 'agentToClient'
  method?: string
  rpcId?: string | number | null
  truncated?: boolean
}

export interface ToolProcessItem {
  id: string
  type: 'command' | 'fileRead' | 'fileWrite' | 'other'
  title: string
  status: 'running' | 'success' | 'error'
  paramsPreview: string
  resultPreview: string
  paramsDetail: unknown
  resultDetail: unknown
  rpcIds: Array<string | number>
}

interface JsonRpcPacket {
  direction?: 'clientToAgent' | 'agentToClient'
  message?: Record<string, any>
  truncated?: boolean
}

interface PendingRpc {
  id: string | number
  method: string
  params: unknown
  result?: unknown
  error?: unknown
  truncated?: boolean
}

function previewValue(value: unknown, maxLen = 96): string {
  if (value === undefined || value === null) return ''
  const text =
    typeof value === 'string' ? value : JSON.stringify(value, undefined, 0)
  if (!text) return ''
  return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text
}

function compactResult(value: unknown): unknown {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return value
  const obj = value as Record<string, unknown>
  const result: Record<string, unknown> = { ...obj }
  for (const key of ['content', 'output']) {
    if (typeof result[key] === 'string') {
      const text = result[key]
      result[key] = text.length > 2000 ? `${text.slice(0, 2000)}...` : text
    }
  }
  return result
}

function normalizeMethodName(method: string): string {
  return method.split('/').pop() || method
}

function classifyProcessType(
  method: string,
  params: unknown
): ToolProcessItem['type'] {
  const name = normalizeMethodName(method).toLowerCase()
  if (
    [
      'createterminal',
      'terminaloutput',
      'waitforterminalexit',
      'killterminal',
      'releaseterminal',
    ].includes(name)
  ) {
    return 'command'
  }
  if (name === 'readtextfile' || name.includes('fileread')) return 'fileRead'
  if (name === 'writetextfile' || name.includes('filewrite')) return 'fileWrite'

  const rawKind =
    params && typeof params === 'object'
      ? String((params as Record<string, unknown>)['kind'] ?? '')
      : ''
  if (rawKind === 'run') return 'command'
  if (rawKind === 'read') return 'fileRead'
  if (rawKind === 'edit') return 'fileWrite'
  return 'other'
}

function buildProcessTitle(
  type: ToolProcessItem['type'],
  method: string
): string {
  if (type === 'command') return '运行命令'
  if (type === 'fileRead') return '读取文件'
  if (type === 'fileWrite') return '写入文件'
  return normalizeMethodName(method) || '其他'
}

function typeFromActionTitle(title: string): ToolProcessItem['type'] {
  if (title.startsWith('执行命令') || title.startsWith('运行命令'))
    return 'command'
  if (title.startsWith('读取文件')) return 'fileRead'
  if (title.startsWith('写入文件')) return 'fileWrite'
  return 'other'
}

function commandMergeKey(rpc: PendingRpc): string | null {
  if (classifyProcessType(rpc.method, rpc.params) !== 'command') return null
  const name = normalizeMethodName(rpc.method).toLowerCase()
  const params =
    rpc.params && typeof rpc.params === 'object'
      ? (rpc.params as Record<string, unknown>)
      : {}
  const result =
    rpc.result && typeof rpc.result === 'object'
      ? (rpc.result as Record<string, unknown>)
      : {}
  if (name === 'createterminal') {
    const terminalId = result['terminalId']
    return terminalId === undefined || terminalId === null
      ? String(rpc.id)
      : String(terminalId)
  }
  const terminalId = params['terminalId']
  return terminalId === undefined || terminalId === null
    ? null
    : String(terminalId)
}

function parseJsonRpcPackets(items: ToolLogItem[]): PendingRpc[] {
  const pending = new Map<string | number, PendingRpc>()
  const ordered: PendingRpc[] = []

  for (const item of items) {
    if (item.type !== 'jsonrpc') continue
    const packet = safeJsonParse(
      item.content,
      null,
      'agentTool.jsonrpcProcess'
    ) as JsonRpcPacket | null
    const message = packet?.message
    if (!message) continue
    const rpcId = message['id']
    if (
      typeof rpcId !== 'string' &&
      typeof rpcId !== 'number' &&
      rpcId !== null
    ) {
      continue
    }

    const method =
      typeof message['method'] === 'string' ? message['method'] : undefined
    if (method && rpcId !== null) {
      const rpc: PendingRpc = {
        id: rpcId,
        method,
        params: message['params'],
        truncated: packet.truncated,
      }
      pending.set(rpcId, rpc)
      ordered.push(rpc)
      continue
    }

    if (rpcId === null) continue
    const rpc = pending.get(rpcId)
    if (!rpc) continue
    if ('error' in message) rpc.error = message['error']
    else rpc.result = message['result']
    rpc.truncated = rpc.truncated || packet.truncated
  }

  return ordered
}

function parseToolProcess(items: ToolLogItem[]): ToolProcessItem[] {
  const rpcs = parseJsonRpcPackets(items)

  // 优先尝试从 ACP session/update 通知中提取 process（更完整）
  const acpItems = parseAcpSessionUpdates(items)
  if (acpItems.length > 0) {
    // 将 id-based RPC 作为补充（若 ACP 未覆盖）
    const result = [...acpItems]
    return result
  }

  const result: ToolProcessItem[] = []
  const commandMap = new Map<string, ToolProcessItem>()
  let actionIndex = 0

  for (const item of items) {
    if (item.type !== 'action') continue
    const type = typeFromActionTitle(item.title ?? '')
    result.push({
      id: `action-${++actionIndex}`,
      type,
      title: item.title || buildProcessTitle(type, ''),
      status: item.status ?? 'success',
      paramsPreview: item.content,
      resultPreview: '',
      paramsDetail: item.content ? { content: item.content } : {},
      resultDetail: {},
      rpcIds: [],
    })
  }

  for (const rpc of rpcs) {
    const type = classifyProcessType(rpc.method, rpc.params)
    const status = rpc.error
      ? 'error'
      : rpc.result !== undefined
        ? 'success'
        : 'running'
    const resultDetail =
      rpc.error !== undefined ? { error: rpc.error } : compactResult(rpc.result)
    const baseItem: ToolProcessItem = {
      id: String(rpc.id),
      type,
      title: buildProcessTitle(type, rpc.method),
      status,
      paramsPreview: previewValue(rpc.params),
      resultPreview: previewValue(resultDetail),
      paramsDetail: rpc.params ?? {},
      resultDetail: resultDetail ?? {},
      rpcIds: [rpc.id],
    }

    const mergeKey = commandMergeKey(rpc)
    if (mergeKey) {
      const existed = commandMap.get(mergeKey)
      if (existed) {
        existed.status = status === 'error' ? 'error' : existed.status
        if (status === 'success' && existed.status === 'running') {
          existed.status = 'success'
        }
        existed.resultDetail = {
          ...(typeof existed.resultDetail === 'object' &&
          existed.resultDetail !== null
            ? (existed.resultDetail as Record<string, unknown>)
            : {}),
          [normalizeMethodName(rpc.method)]: resultDetail ?? {},
        }
        existed.resultPreview = previewValue(existed.resultDetail)
        existed.rpcIds.push(rpc.id)
        continue
      }
      commandMap.set(mergeKey, baseItem)
    }
    result.push(baseItem)
  }

  return result
}

/**
 * 从 ACP session/update 通知（tool_call / tool_call_update）中提取 process items。
 * 按 toolCallId 分组，合并 pending→in_progress→completed 状态变化。
 */
function parseAcpSessionUpdates(items: ToolLogItem[]): ToolProcessItem[] {
  const ordered: string[] = []
  const byId = new Map<
    string,
    {
      id: string
      kind: string
      title: string
      status: ToolProcessItem['status']
      locations: string[]
      rawInput: Record<string, unknown>
      content: unknown[]
    }
  >()

  for (const item of items) {
    if (item.type !== 'jsonrpc') continue
    const packet = safeJsonParse(
      item.content,
      null,
      'agentTool.acpProcess'
    ) as {
      direction?: string
      message?: Record<string, any>
    } | null
    const msg = packet?.message
    if (!msg || msg['method'] !== 'session/update') continue
    const params = msg['params'] as Record<string, any> | undefined
    const update = params?.['update'] as Record<string, any> | undefined
    if (!update) continue

    const sessionUpdate = String(update['sessionUpdate'] ?? '')
    if (sessionUpdate !== 'tool_call' && sessionUpdate !== 'tool_call_update')
      continue

    const toolCallId = String(update['toolCallId'] ?? '')
    if (!toolCallId) continue

    const kind = String(update['kind'] ?? 'other')
    const title = String(update['title'] ?? kind)
    const statusRaw = String(update['status'] ?? '')
    const locations: string[] = Array.isArray(update['locations'])
      ? (update['locations'] as Array<{ path?: string }>)
          .map((l) => l.path ?? '')
          .filter(Boolean)
      : []
    const rawInput =
      update['rawInput'] && typeof update['rawInput'] === 'object'
        ? (update['rawInput'] as Record<string, unknown>)
        : {}
    const contentArr = Array.isArray(update['content']) ? update['content'] : []

    if (!byId.has(toolCallId)) {
      ordered.push(toolCallId)
      byId.set(toolCallId, {
        id: toolCallId,
        kind,
        title,
        status: 'running',
        locations,
        rawInput,
        content: [],
      })
    }

    const entry = byId.get(toolCallId)!
    // 用最新 title（通常 update 时会有更具体的 title）
    if (title && title !== kind) entry.title = title
    if (locations.length > 0) entry.locations = locations
    if (contentArr.length > 0) entry.content.push(...contentArr)

    if (statusRaw === 'completed') entry.status = 'success'
    else if (statusRaw === 'failed') entry.status = 'error'
    else if (statusRaw === 'in_progress' && entry.status === 'running') {
      entry.status = 'running'
    }
  }

  if (ordered.length === 0) return []

  return ordered.map((id) => {
    const e = byId.get(id)!
    const type = classifyAcpKind(e.kind)
    const paramsDetail: Record<string, unknown> = { ...e.rawInput }
    if (e.locations.length > 0) paramsDetail.path = e.locations[0]
    const resultDetail =
      e.content.length > 0
        ? { content: e.content.map((c: any) => c?.content?.text ?? c).join('') }
        : {}
    return {
      id,
      type,
      title: e.title || buildProcessTitle(type, e.kind),
      status: e.status,
      paramsPreview: e.locations[0] ?? previewValue(e.rawInput),
      resultPreview: previewValue(resultDetail),
      paramsDetail,
      resultDetail,
      rpcIds: [],
    }
  })
}

function classifyAcpKind(kind: string): ToolProcessItem['type'] {
  if (kind === 'execute') return 'command'
  if (kind === 'read') return 'fileRead'
  if (kind === 'edit' || kind === 'write') return 'fileWrite'
  return 'other'
}

/**
 * 将原始 logs 文本解析为结构化日志条目数组。
 *
 * 原始格式每行：`[status] title: content` 或 `[status] title`
 * - status 为 running/success/error 时 → type=action
 * - 其他内容 → type=text，相邻 text 行自动合并
 *
 * 当工具整体已完成（toolStatus=success/error）时，残留的 running 条目
 * 自动升级为 success，避免显示 loading 图标。
 */
function parseToolLogs(raw: string, toolStatus: string): ToolLogItem[] {
  if (!raw.trim()) return []

  const lines = raw.split('\n')
  const items: ToolLogItem[] = []

  const ACTION_RE = /^\[(running|success|error)\] (.+?)(?:: (.*))?$/
  const JSONRPC_RE = /^\[jsonrpc\] (.*)$/

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue

    const jsonrpcMatch = trimmed.match(JSONRPC_RE)
    if (jsonrpcMatch) {
      const rawJson = jsonrpcMatch[1] ?? ''
      const packet = safeJsonParse(rawJson, null, 'agentTool.jsonrpcLog') as {
        direction?: 'clientToAgent' | 'agentToClient'
        message?: Record<string, any>
        truncated?: boolean
      } | null
      const message = packet?.message
      items.push({
        type: 'jsonrpc',
        title: 'JSON-RPC',
        content: packet ? JSON.stringify(packet, null, 2) : rawJson,
        direction: packet?.direction,
        method:
          typeof message?.['method'] === 'string'
            ? message['method']
            : undefined,
        rpcId:
          typeof message?.['id'] === 'string' ||
          typeof message?.['id'] === 'number' ||
          message?.['id'] === null
            ? message['id']
            : undefined,
        truncated: packet?.truncated,
      })
      continue
    }

    const m = trimmed.match(ACTION_RE)
    if (m) {
      items.push({
        type: 'action',
        status: m[1] as 'running' | 'success' | 'error',
        title: m[2]!.trim(),
        content: (m[3] ?? '').trim(),
      })
    } else {
      // 纯文本行：与上一条 text 合并
      const last = items[items.length - 1]
      if (last && last.type === 'text') {
        last.content = last.content ? last.content + '\n' + trimmed : trimmed
      } else {
        items.push({ type: 'text', content: trimmed })
      }
    }
  }

  // 工具已完成时，把所有残留 running 升级为 success
  if (toolStatus === 'success' || toolStatus === 'error') {
    for (const item of items) {
      if (item.type === 'action' && item.status === 'running') {
        item.status = 'success'
      }
    }
  }

  return items
}

/**
 * @Api /claw/agentTool/getLogs
 * @Summary 获取工具调用结构化日志
 * @BodyParam toolCallId string 工具调用唯一 ID
 * @ReturnDataExample {"items":[{"type":"action","status":"success","title":"读取文件","content":"src/index.ts"}],"process":[{"id":"1","type":"fileRead","title":"读取文件","status":"success","paramsPreview":"{\"path\":\"src/index.ts\"}","resultPreview":"{\"content\":\"...\"}","paramsDetail":{"path":"src/index.ts"},"resultDetail":{"content":"..."},"rpcIds":[1]}],"status":"success","durationMs":1200}
 */
router.post(
  '/claw/agentTool/getLogs',
  apiHandler(async (req, res) => {
    const { toolCallId } = req.body
    const userId = (req as unknown as AuthRequest).user.userId
    const { t } = useI18n(req)

    if (!toolCallId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.agentToolCallIdRequired')
      )

    const row = clawDb.findAgentToolByCallId(String(toolCallId))
    if (!row || row.user_id !== userId)
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.agentToolNotFound')
      )

    const items = parseToolLogs(row.logs, row.status)
    return success(res, {
      items,
      process: parseToolProcess(items),
      status: row.status,
      durationMs: row.duration_ms,
    })
  })
)

export default router
