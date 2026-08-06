/**
 * agentChat — Agent 对话 WebSocket composable
 * 路径: {apiBase}/websocket/agent
 *
 * @param agentId          Agent ID
 * @param initialSessionId 初始显示的会话 ID，0 表示使用最近一个会话
 */
import { io, Socket } from 'socket.io-client'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { resolveApiPath } from '../api/base'
import type { AgentMessage, Part } from '../components/AgentChat/types.ts'
import { generateId } from '../utils/utils'
import {
  normalizeAgentChatMessages,
  upsertAgentChatMessage,
} from './agentChatMessage.ts'
import { useAuth } from './auth.ts'

interface WsMsg {
  id: string
  type: string
  msg?: string
  data?: any
}

function translateIfReady(t: (key: string) => string, key: string) {
  const value = t(key)
  return value === key ? '' : value
}

function normalizeAskOptions(
  options: any[],
  t: (key: string) => string
): Array<string | { label: string; value: string }> {
  if (!Array.isArray(options)) return []
  const approveLabel =
    translateIfReady(t, 'claw.compAuditViewModal.approve') || '审核合并'
  const cancelLabel =
    translateIfReady(t, 'claw.compAuditViewModal.cancelMerge') || '取消合并'
  return options
    .map((option: any, index: number) => {
      if (typeof option === 'string') return option
      const value = String(option?.value ?? option?.id ?? index)
      if (value === 'approved') return { label: approveLabel, value }
      if (value === 'cancelled') return { label: cancelLabel, value }
      if (value === 'rejected') return null
      return {
        label: String(option?.label ?? ''),
        value,
      }
    })
    .filter(Boolean) as Array<string | { label: string; value: string }>
}

function normalizeAskAnswer(
  answer: any,
  options: Array<string | { label: string; value: string }>
) {
  const text = String(answer ?? '').trim()
  if (!text) return undefined
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const command = lines[0] ?? text
  if (command === 'rejected') return lines.slice(1).join('\n') || text
  const matched = options.find((option) => {
    if (typeof option === 'string') return option === command
    return option.value === command || option.label === command
  })
  return matched
    ? typeof matched === 'string'
      ? matched
      : matched.label
    : text
}

function buildPartsFromContent(
  content: any,
  t: (key: string) => string
): Part[] {
  const parts: Part[] = []

  // Text content
  if (content.text) {
    parts.push({ type: 'text', text: content.text })
  }

  // Images
  if (content.images?.length) {
    for (const img of content.images) {
      const url = typeof img === 'string' ? img : img.url
      const name = typeof img === 'string' ? '' : (img.name ?? '')
      parts.push({ type: 'image', name, url, size: img.size })
    }
  }

  // Files
  if (content.files?.length) {
    for (const f of content.files) {
      const url = typeof f === 'string' ? f : f.url
      const name =
        typeof f === 'string' ? url.split('/').pop() || url : (f.name ?? '')
      parts.push({ type: 'file', name, url, size: f.size ?? 0 })
    }
  }

  // Stage (non-tool stages — lifecycle, etc.)
  if (content.stage && !content.meta?.toolName) {
    parts.push({
      type: 'stage',
      title: content.stage.title,
      status: content.stage.status,
      success: content.stage.success,
      error: content.stage.error,
    })
  }

  // Tool card (stage with toolName)
  if (content.stage && content.meta?.toolName) {
    parts.push({
      type: 'tool',
      toolName: content.meta.toolName,
      label: content.meta.label ?? content.meta.toolName,
      detail: content.meta.detail,
      toolCallId: content.meta.toolCallId,
      status: content.stage.status,
      paramsPreview: content.stage.success || content.stage.error || undefined,
    })
  }

  // Workflow card
  if (content.workflow) {
    parts.push({
      type: 'workflow',
      name: content.workflow.name ?? '',
      title: content.workflow.title ?? content.workflow.name ?? '',
      status: content.workflow.status ?? 'running',
      logId: content.workflow.logId,
      inputs: content.workflow.inputs,
      summary: content.workflow.summary,
    })
  }

  // Review card
  if (content.review) {
    parts.push({
      type: 'review',
      id: content.review.id,
      reviewType: content.review.type ?? 'code',
      title: content.review.title ?? '',
      summary: content.review.summary ?? '',
      status: content.review.status ?? 'pending',
    })
  }

  // Action view
  if (content.actionView) {
    parts.push({
      type: 'actionView',
      label: content.actionView.label ?? '',
      data: content.actionView.data,
    })
  }

  // Asks (Q&A)
  if (content.asks?.length) {
    for (const a of content.asks) {
      const options = normalizeAskOptions(a.options ?? [], t)
      parts.push({
        type: 'ask',
        id: a.id ?? '',
        question: a.question ?? '',
        options,
        optionActive: a.answered ? 0 : -1,
        optionInput: '',
        optionSelected: normalizeAskAnswer(a.answered, options),
      })
    }
  }

  // Suggests
  if (content.suggests?.length) {
    for (const s of content.suggests) {
      parts.push({
        type: 'suggest',
        text: s.text ?? '',
        checked: false,
        icon: s.icon,
      })
    }
  }

  return parts
}

function contentToMessage(raw: any, _t: (key: string) => string): AgentMessage {
  const content = typeof raw.content === 'object' ? raw.content : {}
  const images = Array.isArray(content.images)
    ? content.images.map((img: any) =>
        typeof img === 'string'
          ? { name: '', url: img }
          : {
              name: img?.name ?? '',
              url: img?.url ?? '',
              size: img?.size ?? 0,
            }
      )
    : undefined
  const files = Array.isArray(content.files)
    ? content.files.map((file: any) => {
        const url = typeof file === 'string' ? file : (file?.url ?? '')
        return {
          name:
            typeof file === 'string'
              ? url.split('/').pop() || url
              : file?.name || url.split('/').pop() || url,
          url,
          size: typeof file === 'string' ? 0 : (file?.size ?? 0),
          type: typeof file === 'string' ? undefined : file?.type,
        }
      })
    : undefined

  const msg: AgentMessage = {
    id: raw.id ?? generateId(),
    role: raw.role ?? content.role ?? 'assistant',
    content: content.text ?? undefined,
    images,
    files,
    stage: content.stage ?? undefined,
    workflow: content.workflow ?? undefined,
    review: content.review ?? undefined,
    meta: content.meta ?? undefined,
    asks: content.asks?.map((a: any) => {
      const options = normalizeAskOptions(a.options ?? [], _t)
      return {
        id: a.id ?? '',
        question: a.question ?? '',
        options,
        optionActive: a.answered ? 0 : -1,
        optionInput: '',
        optionSelected: normalizeAskAnswer(a.answered, options),
      }
    }),
    suggests: (content.suggests ?? []).map((s: any) => ({
      text: s.text ?? '',
      checked: false,
      icon: s.icon,
    })),
    actionView: content.actionView ?? undefined,
    timestamp: content.timestamp
      ? new Date(Number(content.timestamp)).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })
      : new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
  }

  // Build parts array from content (new Part-based model)
  // If backend already sent parts, use them directly (forward compat)
  if (
    content.parts &&
    Array.isArray(content.parts) &&
    content.parts.length > 0
  ) {
    msg.parts = content.parts
  } else {
    msg.parts = buildPartsFromContent(content, _t)
  }

  return msg
}

export interface AgentChatOptions {
  /** Callback when a session title is auto-generated by the backend */
  onSessionTitleUpdated?: (sessionId: number, title: string) => void
}

export function useAgentChat(
  agentId: number,
  initialSessionId = 0,
  options?: AgentChatOptions
) {
  const { t } = useI18n()
  const socket = ref<Socket | null>(null)
  const connected = ref(false)
  const authenticated = ref(false)
  const loading = ref(false)
  const initialLoading = ref(false)
  const messages = ref<AgentMessage[]>([])
  const hasMoreHistory = ref(false)
  const historyLoading = ref(false)
  const currentSessionId = ref<number>(initialSessionId)

  // Tracks which sessions are actively being processed by the backend,
  // updated via WebSocket 'sessionRunning' events. Persists across session
  // switches so switching away and back preserves the "thinking" indicator.
  const sessionRunningMap = ref<Record<number, boolean>>({})
  let pendingNewSession: Promise<number> | null = null
  let resolveNewSession: ((sessionId: number) => void) | null = null
  let rejectNewSession: ((error: Error) => void) | null = null

  const authStore = useAuth()

  const isCurrentSessionMessage = (data: any) => {
    const msgSessionId = Number(data?.sessionId ?? 0)
    return msgSessionId > 0 && msgSessionId === currentSessionId.value
  }

  const connect = () => {
    if (socket.value?.connected) return
    initialLoading.value = true

    socket.value = io(window.location.origin, {
      path: resolveApiPath('/websocket/agent'),
      transports: ['websocket', 'polling'],
    })

    socket.value.on('connect', () => {
      connected.value = true
      socket.value?.emit('message', {
        id: generateId(),
        type: 'auth',
        data: { token: authStore.getAuthHeader() },
      })
      socket.value?.emit('message', {
        id: generateId(),
        type: 'locale',
        data: { locale: localStorage.getItem('locale') || 'zh-CN' },
      })
    })

    socket.value.on('message', (msg: WsMsg) => {
      handleMessage(msg)
    })

    socket.value.on('disconnect', () => {
      connected.value = false
      authenticated.value = false
    })
  }

  const handleMessage = (msg: WsMsg) => {
    switch (msg.type) {
      case 'authSuccess':
        authenticated.value = true
        subscribe()
        break

      case 'subscribeSuccess':
        // 如果已有指定的 sessionId，加载该会话的历史消息，避免加载到最新会话导致 sessionId 不匹配
        if (currentSessionId.value > 0) {
          loadHistory(20, undefined, currentSessionId.value)
        } else {
          loadHistory()
        }
        break

      case 'msg':
        if (!isCurrentSessionMessage(msg.data)) break
        loading.value = false
        initialLoading.value = false
        historyLoading.value = false
        addOrUpdate(contentToMessage(msg.data, t))
        break

      case 'msgRemove': {
        const removeId = msg.data?.msgId ?? msg.data?.id
        if (removeId) {
          messages.value = messages.value.filter(
            (m) => m.id !== String(removeId)
          )
        }
        break
      }

      case 'msgHistory': {
        const rows: any[] = msg.data?.messages ?? []
        const isLoadMore = msg.data?.beforeId != null
        const sessionId = Number(msg.data?.sessionId ?? 0)
        // Always reset loading states first, regardless of session matching,
        // to prevent stuck loading indicators when the sessionId check below fails.
        historyLoading.value = false
        loading.value = false
        if (!isLoadMore) {
          initialLoading.value = false
        }
        if (
          pendingNewSession ||
          sessionId <= 0 ||
          (currentSessionId.value > 0 && sessionId !== currentSessionId.value)
        ) {
          break
        }
        hasMoreHistory.value = msg.data?.hasMore ?? false
        if (!isLoadMore) {
          // 刷新后从历史消息中恢复 sessionId
          if (currentSessionId.value === 0 && msg.data?.sessionId > 0) {
            currentSessionId.value = msg.data.sessionId
          }
        }
        // Build local tool status map before replacing (defensive: prevent
        // stale server data from reverting completed tools to 'running')
        const localToolStatus = new Map<string, string>()
        if (!isLoadMore) {
          for (const m of messages.value) {
            const toolCallId = m.meta?.toolCallId
            if (toolCallId && m.stage?.status) {
              localToolStatus.set(toolCallId, m.stage.status)
            }
          }
        }
        if (isLoadMore) {
          // Prepend older messages, preserving existing list
          messages.value = normalizeAgentChatMessages([
            ...rows.map((r: any) => contentToMessage(r, t)),
            ...messages.value,
          ])
        } else {
          messages.value = normalizeAgentChatMessages(
            rows.map((r: any) => contentToMessage(r, t))
          )
        }
        // Merge local tool statuses: if a tool was 'success'/'error' locally,
        // don't let server return it to 'running'
        if (localToolStatus.size > 0) {
          for (const m of messages.value) {
            const toolCallId = m.meta?.toolCallId
            if (toolCallId && m.stage?.status === 'running') {
              const localStatus = localToolStatus.get(toolCallId)
              if (localStatus && localStatus !== 'running') {
                m.stage.status = localStatus as 'success' | 'error'
              }
            }
          }
        }
        break
      }

      case 'msgsCleared':
        messages.value = []
        hasMoreHistory.value = false
        break

      case 'sessionChanged': {
        // 会话切换仅影响发起操作的客户端，其他订阅页面保持当前会话。
        break
      }

      case 'sendMsgSuccess':
        if (msg.data?.sessionId && currentSessionId.value === 0) {
          currentSessionId.value = msg.data.sessionId
        }
        // Remove optimistic message by socket message ID (matches the client's
        // socket.emit('message', { id: correlationId, ... }) call.)
        // The backend echoes back the same request ID as msg.id.
        if (msg.id) {
          _removeOptimistic(msg.id)
        }
        break

      case 'sendMsgAck':
        // Server confirmed persistence — optimistic msg already removed by sendMsgSuccess
        break

      case 'sessionRunning':
        if (msg.data?.sessionId != null) {
          const sid = Number(msg.data.sessionId)
          sessionRunningMap.value = {
            ...sessionRunningMap.value,
            [sid]: !!msg.data.running,
          }
        }
        break

      case 'sessionTitleUpdated':
        if (msg.data?.sessionId && msg.data?.title) {
          options?.onSessionTitleUpdated?.(
            Number(msg.data.sessionId),
            String(msg.data.title)
          )
        }
        break

      case 'newSessionSuccess':
        loading.value = false
        initialLoading.value = false
        historyLoading.value = false
        if (Number(msg.data?.sessionId) > 0) {
          const sessionId = Number(msg.data.sessionId)
          currentSessionId.value = sessionId
          messages.value = []
          hasMoreHistory.value = false
          resolveNewSession?.(sessionId)
        } else {
          rejectNewSession?.(new Error('invalid new session response'))
        }
        pendingNewSession = null
        resolveNewSession = null
        rejectNewSession = null
        break

      case 'switchSessionSuccess':
        loading.value = false
        initialLoading.value = false
        if (msg.data?.sessionId) {
          currentSessionId.value = msg.data.sessionId
          messages.value = []
          hasMoreHistory.value = false
          loadHistory(20, undefined, currentSessionId.value)
        }
        break

      case 'error':
        loading.value = false
        historyLoading.value = false
        initialLoading.value = false
        // Remove any optimistic messages on error
        if (msg.data?.correlationId) {
          _removeOptimistic(msg.data.correlationId)
        }
        rejectNewSession?.(new Error(msg.msg ?? 'agent chat error'))
        pendingNewSession = null
        resolveNewSession = null
        rejectNewSession = null
        console.error('[AgentChat]', msg.msg)
        break
    }
  }

  const addOrUpdate = (msg: AgentMessage) => {
    messages.value = upsertAgentChatMessage(messages.value, msg)
  }

  const subscribe = () => {
    socket.value?.emit('message', {
      id: generateId(),
      type: 'subscribe',
      data: { agentId },
    })
  }

  const loadHistory = (limit = 20, beforeId?: number, sessionId?: number) => {
    historyLoading.value = true
    socket.value?.emit('message', {
      id: generateId(),
      type: 'history',
      data: {
        agentId,
        limit,
        ...(beforeId != null ? { beforeId } : {}),
        ...(sessionId != null && sessionId > 0 ? { sessionId } : {}),
      },
    })
  }

  const loadMoreHistory = () => {
    if (!hasMoreHistory.value || historyLoading.value) return
    // Use the ID of the oldest message as cursor
    const oldestId =
      messages.value.length > 0 ? Number(messages.value[0].id) : undefined
    loadHistory(20, oldestId, currentSessionId.value || undefined)
  }

  /** Socket message ID (from emit) → optimistic message ID */
  const _optimisticMap = new Map<string, string>()

  const sendMsg = async (text: string, images?: any[], files?: any[]) => {
    if (
      !text.trim() &&
      (!images || images.length === 0) &&
      (!files || files.length === 0)
    )
      return
    if (!authenticated.value) return
    let sessionId = currentSessionId.value
    if (!sessionId) {
      try {
        sessionId = await newSession()
      } catch {
        return
      }
    }
    if (!sessionId) return

    // ── Optimistic update: insert user message immediately ──
    const correlationId = generateId()
    const optimisticId = `opt-${correlationId}`
    const parts: Part[] = []
    if (text.trim()) {
      parts.push({ type: 'text', text })
    }
    if (images?.length) {
      for (const img of images) {
        parts.push({
          type: 'image',
          name: img.name ?? '',
          url: img.url,
          size: img.size,
        })
      }
    }
    if (files?.length) {
      for (const f of files) {
        parts.push({ type: 'file', name: f.name, size: f.size, url: f.url })
      }
    }
    const optimisticMsg: AgentMessage = {
      id: optimisticId,
      role: 'user',
      parts,
      timestamp: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    }
    messages.value = [...messages.value, optimisticMsg]
    _optimisticMap.set(correlationId, optimisticId)

    loading.value = true
    socket.value?.emit('message', {
      id: correlationId,
      type: 'sendMsg',
      data: {
        agentId,
        text,
        sessionId,
        images: images?.map((img) => ({
          name: img.name,
          url: img.url,
          size: img.size,
        })),
        files: files?.map((f) => ({ name: f.name, size: f.size })),
      },
    })
  }

  /** Remove optimistic message by socket message ID */
  const _removeOptimistic = (msgId: string) => {
    const optId = _optimisticMap.get(msgId)
    if (optId) {
      messages.value = messages.value.filter((m) => m.id !== optId)
      _optimisticMap.delete(msgId)
    }
  }

  const clearMessages = () => {
    if (!authenticated.value) return
    socket.value?.emit('message', {
      id: generateId(),
      type: 'clearMsgs',
      data: { agentId },
    })
  }

  /**
   * 回答 ask 问题（不创建 user message、不切 turn）。
   * 前端仅更新 ask 组件状态，后端更新 DB 并继续 workflow。
   */
  const answerAsk = (msgId: string, text: string) => {
    if (!authenticated.value || !socket.value) return
    const sessionId = currentSessionId.value
    if (!sessionId) return
    socket.value.emit('message', {
      id: generateId(),
      type: 'answerAsk',
      data: { agentId, sessionId, msgId, text },
    })
  }

  /**
   * 仅重置本地 UI 状态（清空消息、重置 sessionId），不调用后端创建会话。
   * 真正的会话创建会在用户发送消息时由 sendMsg() 自动触发。
   */
  const resetSession = () => {
    currentSessionId.value = 0
    messages.value = []
    hasMoreHistory.value = false
    initialLoading.value = false
    historyLoading.value = false
  }

  const newSession = (): Promise<number> => {
    if (pendingNewSession) return pendingNewSession
    if (!authenticated.value || !socket.value) {
      return Promise.reject(new Error('agent chat websocket is not ready'))
    }
    currentSessionId.value = 0
    messages.value = []
    hasMoreHistory.value = false
    initialLoading.value = false
    historyLoading.value = false
    pendingNewSession = new Promise<number>((resolve, reject) => {
      resolveNewSession = resolve
      rejectNewSession = reject
    })
    socket.value.emit('message', {
      id: generateId(),
      type: 'newSession',
      data: { agentId },
    })
    return pendingNewSession
  }

  const switchSession = (sessionId: number) => {
    if (!authenticated.value || sessionId <= 0) return
    currentSessionId.value = sessionId
    messages.value = []
    hasMoreHistory.value = false
    loadHistory(20, undefined, sessionId)
  }

  const disconnect = () => {
    socket.value?.disconnect()
    socket.value = null
    connected.value = false
    authenticated.value = false
  }

  /** Whether the currently viewed session is running on the backend (driven by WS) */
  const currentSessionMsgLoading = computed(() => {
    const sid = currentSessionId.value
    return sid > 0 ? (sessionRunningMap.value[sid] ?? false) : false
  })

  const setSessionRunningForTest = (sessionId: number, running: boolean) => {
    if (sessionId <= 0) return
    sessionRunningMap.value = {
      ...sessionRunningMap.value,
      [sessionId]: !!running,
    }
  }

  onBeforeUnmount(disconnect)

  return {
    connected,
    authenticated,
    loading,
    initialLoading,
    messages,
    hasMoreHistory,
    historyLoading,
    currentSessionId,
    currentSessionMsgLoading,
    connect,
    disconnect,
    sendMsg,
    answerAsk,
    clearMessages,
    resetSession,
    newSession,
    switchSession,
    loadHistory,
    loadMoreHistory,
    setSessionRunningForTest,
  }
}
