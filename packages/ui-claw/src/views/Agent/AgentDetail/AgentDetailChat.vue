<script setup lang="ts">
import AgentChat from '@/components/AgentChat/index.vue'
import type {
  AgentMessage,
  MessageAsk,
  SendMessageData,
  SlashCommand,
  ToolAction,
} from '@/components/AgentChat/types'
import { useAgentChat } from '@/composables/agentChat'
import {
  normalizeAgentChatMessages,
  upsertAgentChatMessage,
} from '@/composables/agentChatMessage'
import type { Agent } from '@/types'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { message, Modal } from 'ant-design-vue'
import History from '~icons/lucide/history'
import Info from '~icons/lucide/info'
import MoreHorizontal from '~icons/lucide/more-horizontal'
import ScrollText from '~icons/lucide/scroll-text'
import Settings from '~icons/lucide/settings'
import Trash2 from '~icons/lucide/trash-2'
import AgentDetailChatSessionModal from './AgentDetailChatSessionModal.vue'
import AgentDetailConfigModal from './AgentDetailConfigModal.vue'
import AgentDetailExternalInfoModal from './AgentDetailExternalInfoModal.vue'
import AuditViewModal from '@/claw/components/AuditViewModal.vue'
import WorkflowLogViewDialog from '@/claw/views/Workflow/WorkflowLogViewDialog.vue'
import apiClient from '@/claw/api/client'
import {
  getChatSessionLogUrl,
  deleteChatSession,
} from '@/claw/api/agentSession'
import { listSkills, type Skill } from '@/claw/api/skill'
import { copyText } from '@/utils/utils'
import { testActionSet, testActionUnset } from '@/utils/test'

const { t } = useI18n()

const props = withDefaults(
  defineProps<{
    agentId: number
    agentTitle: string
    agentAvatar?: string | null
    agent?: Agent | null
    /** 初始显示的会话 ID，0 表示使用最近一个会话 */
    sessionId?: number
    /** 是否显示聊天框顶部 header，默认 true */
    showHeader?: boolean
    /** 是否显示会话历史入口，默认 true */
    showSessionAction?: boolean
  }>(),
  {
    sessionId: 0,
    agent: null,
    showHeader: true,
    showSessionAction: true,
    agentAvatar: null,
  }
)

const emit = defineEmits<{
  updated: [patch: Partial<Agent>]
  sessionTitleUpdated: [sessionId: number, title: string]
  sessionCreated: [sessionId: number]
}>()

const {
  loading,
  initialLoading,
  connected,
  authenticated,
  messages,
  hasMoreHistory,
  historyLoading,
  currentSessionId,
  currentSessionMsgLoading,
  connect,
  sendMsg,
  answerAsk,
  loadHistory,
  loadMoreHistory,
  clearMessages,
  newSession,
  switchSession,
  setSessionRunningForTest,
} = useAgentChat(props.agentId, props.sessionId, {
  onSessionTitleUpdated: (sessionId, title) => {
    emit('sessionTitleUpdated', sessionId, title)
  },
})

// 当 currentSessionId 从 0 变为正数（新会话创建）时通知父组件刷新会话列表
watch(currentSessionId, (newId, oldId) => {
  if (newId > 0 && oldId === 0) {
    emit('sessionCreated', newId)
  }
})

const chatAgentRef = ref<InstanceType<typeof AgentChat>>()
const showSessionModal = ref(false)
const showConfigModal = ref(false)
const showExternalInfoModal = ref(false)
const auditViewVisible = ref(false)
const currentAuditId = ref<number | null>(null)
const auditStatusById = ref<
  Record<number, 'approved' | 'rejected' | 'cancelled'>
>({})
const workflowLogViewRef = ref<InstanceType<typeof WorkflowLogViewDialog>>()
const skills = ref<Skill[]>([])
const currentAuditStatus = computed(() =>
  currentAuditId.value ? auditStatusById.value[currentAuditId.value] : undefined
)
const isExternalToolAgent = computed(
  () => props.agent?.agentType === 'externalTool'
)

/**
 * 草稿管理：切换会话时保存当前输入，恢复目标会话的输入。
 * key 为 sessionId（0 表示新建的未保存会话）
 */
const draftsMap = ref<
  Record<number, { text: string; images: any[]; files: any[] }>
>({})

const saveDraft = (sessionId: number) => {
  const state = chatAgentRef.value?.getInputState()
  if (state) {
    draftsMap.value[sessionId] = state
  }
}

const restoreDraft = (sessionId: number) => {
  const draft = draftsMap.value[sessionId]
  chatAgentRef.value?.setInputState(draft ?? null)
}

// 切换会话时保存草稿，currentSessionId 变化后自动恢复草稿
watch(currentSessionId, (newSid) => {
  restoreDraft(newSid)
})

const copySessionLog = async () => {
  if (!currentSessionId.value) {
    message.info(t('claw.agent.chatNoSession'))
    return
  }
  const result = await getChatSessionLogUrl(
    props.agentId,
    currentSessionId.value
  )
  if (!result.logUrl) {
    message.info(t('claw.agent.chatNoLog'))
    return
  }
  const fullUrl = `${window.location.origin}${result.logUrl}`
  await copyText(fullUrl, t('claw.agent.chatLogCopied'))
}

const loadSkills = async () => {
  try {
    skills.value = await listSkills()
  } catch {
    skills.value = []
  }
}

const handleDeleteConversation = async () => {
  if (!currentSessionId.value) {
    message.info(t('claw.agent.chatNoSession'))
    return
  }
  Modal.confirm({
    title: t('claw.agent.chatDeleteConversation'),
    content: t('claw.agent.chatDeleteConfirm'),
    okText: t('claw.agent.confirmDelete'),
    okType: 'danger',
    cancelText: t('claw.agent.chatCancel'),
    onOk: async () => {
      try {
        const deletedId = currentSessionId.value
        await deleteChatSession(deletedId)
        delete draftsMap.value[deletedId]
        delete draftsMap.value[0]
        messages.value = []
        hasMoreHistory.value = false
        newSession()
        chatAgentRef.value?.setInputState(null)
        message.success(t('claw.agent.chatDeleteConversation'))
      } catch {
        message.error(t('claw.agent.operationFailed'))
      }
    },
  })
}

const handleActionView = (data: any) => {
  if (data?.auditId) {
    currentAuditId.value = Number(data.auditId)
    auditViewVisible.value = true
    return
  }
  if (data?.logId) {
    workflowLogViewRef.value?.show(Number(data.logId))
  }
}

const fetchToolLogs = async (
  toolCallId: string
): Promise<{
  items: any[]
  process?: any[]
  status?: string
  durationMs?: number
}> => {
  const res = await apiClient.post('/claw/agentTool/getLogs', { toolCallId })
  return {
    items: res.data.data?.items ?? [],
    process: res.data.data?.process ?? [],
    status: res.data.data?.status,
    durationMs: res.data.data?.durationMs,
  }
}

const markAuditHandled = (
  status: 'approved' | 'rejected' | 'cancelled',
  answerText: string
) => {
  if (currentAuditId.value) {
    auditStatusById.value = {
      ...auditStatusById.value,
      [currentAuditId.value]: status,
    }
  }
  const isAuditDecisionAsk = (ask: any) => {
    const options = Array.isArray(ask.options) ? ask.options : []
    return options.some((option: any) => {
      if (typeof option === 'string') {
        return (
          option === 'approved' ||
          option === 'rejected' ||
          option === 'cancelled'
        )
      }
      const value = String(option?.value ?? option?.id ?? '')
      return (
        value === 'approved' || value === 'rejected' || value === 'cancelled'
      )
    })
  }
  const formatSelected = () => {
    if (status !== 'rejected') return answerText
    const lines = answerText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    if (lines[0] === 'rejected') {
      return (
        lines.slice(1).join('\n') || t('claw.compAuditViewModal.continueModify')
      )
    }
    return answerText
  }
  const resolveAskSelected = (ask: any) => {
    const options = Array.isArray(ask.options) ? ask.options : []
    const matched = options.find((option: any) => {
      if (typeof option === 'string') return option === status
      return String(option?.value ?? option?.id ?? '') === status
    })
    return matched
      ? String(typeof matched === 'string' ? matched : matched.label)
      : formatSelected()
  }
  messages.value = messages.value.map((item) => {
    const next = { ...item }
    if (next.review?.id === currentAuditId.value) {
      next.review = { ...next.review, status }
    }
    if (next.parts?.length) {
      next.parts = next.parts.map((part: any) => {
        if (
          part.type === 'review' &&
          Number(part.id) === currentAuditId.value
        ) {
          return { ...part, status }
        }
        if (
          part.type === 'actionView' &&
          Number(part.data?.auditId ?? 0) === currentAuditId.value
        ) {
          return {
            ...part,
            data: {
              ...(part.data ?? {}),
              status,
            },
          }
        }
        if (
          part.type === 'ask' &&
          !part.optionSelected &&
          isAuditDecisionAsk(part)
        ) {
          return {
            ...part,
            optionSelected: resolveAskSelected(part),
            optionActive: part.optionActive > 0 ? part.optionActive : 0,
          }
        }
        return part
      })
    }
    const actionViewAuditId = Number(
      (next as any).actionView?.data?.auditId ?? 0
    )
    if (actionViewAuditId === currentAuditId.value) {
      next.actionView = {
        ...(next as any).actionView,
        data: {
          ...((next as any).actionView?.data ?? {}),
          status,
        },
      }
    }
    if (
      next.asks?.length &&
      next.asks.some((ask) => !ask.optionSelected && isAuditDecisionAsk(ask))
    ) {
      next.asks = next.asks.map((ask) =>
        isAuditDecisionAsk(ask)
          ? {
              ...ask,
              optionSelected: ask.optionSelected ?? resolveAskSelected(ask),
              optionActive: ask.optionActive > 0 ? ask.optionActive : 0,
            }
          : ask
      )
    }
    return next
  })
}

const findPendingAuditId = () => {
  for (let i = messages.value.length - 1; i >= 0; i--) {
    const item = messages.value[i] as any
    if (item.review?.status === 'pending' && item.review?.id) {
      return Number(item.review.id)
    }
    const actionView = item.actionView
    const auditId = Number(actionView?.data?.auditId ?? 0)
    const status = String(actionView?.data?.status ?? 'pending')
    if (auditId > 0 && status === 'pending') {
      return auditId
    }
  }
  return 0
}

const resolveAuditStatusFromAskAnswer = (payload: {
  msgId: string
  text: string
  asks?: MessageAsk[]
}): 'approved' | 'rejected' | 'cancelled' | null => {
  const parseDecisionProtocol = (text: string) => {
    const lines = text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    const command = lines[0] ?? text.trim()
    if (command === 'approved') return 'approved'
    if (command === 'rejected') return 'rejected'
    if (command === 'cancelled') return 'cancelled'
    return null
  }
  const submittedDecision = parseDecisionProtocol(payload.text)
  if (submittedDecision) return submittedDecision

  const msg = messages.value.find((item) => item.id === payload.msgId)
  const partAsks = msg?.parts?.filter((part: any) => part.type === 'ask') ?? []
  const asks = [...(msg?.asks ?? []), ...partAsks]
  const submittedAsks = payload.asks ?? []
  for (const submittedAsk of submittedAsks) {
    const matchedAsk = asks.find((ask: any) => ask.id === submittedAsk.id)
    if (!matchedAsk) continue
    const options = Array.isArray((matchedAsk as any).options)
      ? ((matchedAsk as any).options as any[])
      : []
    const isAuditAsk = options.some((option: any) => {
      if (typeof option === 'string') {
        return (
          option === 'approved' ||
          option === 'rejected' ||
          option === 'cancelled'
        )
      }
      const value = String(option?.value ?? option?.id ?? '')
      return (
        value === 'approved' || value === 'rejected' || value === 'cancelled'
      )
    })
    if (isAuditAsk && submittedAsk.optionActive === -1) return 'rejected'
  }
  for (const ask of asks) {
    for (const option of (ask as any).options ?? []) {
      if (typeof option === 'string') {
        if (payload.text === option && option === 'approved') return 'approved'
        if (payload.text === option && option === 'rejected') return 'rejected'
        if (payload.text === option && option === 'cancelled')
          return 'cancelled'
        continue
      }
      if (payload.text !== String(option.label ?? '')) continue
      const value = String(option.value ?? '')
      if (value === 'approved') return 'approved'
      if (value === 'rejected') return 'rejected'
      if (value === 'cancelled') return 'cancelled'
    }
  }
  return null
}

const refreshCurrentHistory = () => {
  if (!currentSessionId.value) return
  window.setTimeout(() => {
    loadHistory(20, undefined, currentSessionId.value)
  }, 300)
}

const handleAuditAction = async (payload: {
  type: 'approve' | 'cancel' | 'continue'
  message?: string
}) => {
  if (!currentAuditId.value) return
  auditViewVisible.value = false
  try {
    if (payload.type === 'approve') {
      const answerText = 'approved'
      answerAsk(String(currentAuditId.value), answerText)
      markAuditHandled('approved', answerText)
    } else if (payload.type === 'cancel') {
      const answerText = 'cancelled'
      answerAsk(String(currentAuditId.value), answerText)
      markAuditHandled('cancelled', answerText)
    } else if (payload.type === 'continue') {
      const answerText = ['rejected', payload.message ?? '']
        .filter(Boolean)
        .join('\n')
      answerAsk(String(currentAuditId.value), answerText)
      markAuditHandled('rejected', answerText)
    }
    refreshCurrentHistory()
  } catch {
    message.error(t('claw.agent.operationFailed'))
  }
}

async function waitForChatReady() {
  const start = Date.now()
  while (
    (!connected.value || !authenticated.value) &&
    Date.now() - start < 15_000
  ) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  if (!connected.value || !authenticated.value) {
    throw new Error('agent chat websocket auth timeout')
  }
}

onMounted(() => {
  connect()
  loadSkills()
  testActionSet('chat.openConfig', () => {
    showConfigModal.value = true
  })
  testActionSet('chat.openExternalInfo', () => {
    showExternalInfoModal.value = true
  })
  testActionSet('chat.openSessions', () => {
    showSessionModal.value = true
  })
  testActionSet('chat.newSession', async () => {
    await waitForChatReady()
    return handleNewSession()
  })
  testActionSet('chat.currentSessionId', () => currentSessionId.value)
  testActionSet('chat.deleteConversation', () => handleDeleteConversation())
  testActionSet('chat.getMessages', () =>
    messages.value.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      parts: m.parts,
      workflow: m.workflow,
      stage: m.stage,
    }))
  )
  testActionSet('chat.sendAndWait', async (text: string) => {
    await waitForChatReady()
    const marker = String(text)
    handleChatSend({ content: text, images: [], files: [] })
    const start = Date.now()
    let userMessageSeen = false
    let userIndex = -1
    while (Date.now() - start < 180_000) {
      if (!userMessageSeen) {
        userIndex = messages.value.findIndex((item) => {
          if (item.role !== 'user') return false
          // Part-based 消息：文本在 parts[].text 里
          if (item.parts?.length) {
            return item.parts.some(
              (p) => p.type === 'text' && (p as any).text === marker
            )
          }
          // Legacy 消息：文本在 content 字段里
          return item.content === marker
        })
        if (userIndex >= 0) userMessageSeen = true
      }
      if (userMessageSeen && userIndex >= 0) {
        const assistant = messages.value
          .slice(userIndex + 1)
          .find((item) => item.role === 'assistant')
        if (assistant && !loading.value) return
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    throw new Error('chat response timeout')
  })
  testActionSet('chat.openLatestAudit', async () => {
    for (const item of [...messages.value].reverse()) {
      const reviewId = item.review?.id
      if (reviewId) {
        currentAuditId.value = Number(reviewId)
        auditViewVisible.value = true
        return Number(reviewId)
      }
      const auditId = (item as any).actionView?.data?.auditId
      if (auditId) {
        currentAuditId.value = Number(auditId)
        auditViewVisible.value = true
        return Number(auditId)
      }
    }
    const res = await apiClient.post('/claw/agentAudit/list', {
      agentId: props.agentId,
      status: 'pending',
      limit: 1,
    })
    const audit = res.data.data?.records?.[0]
    if (!audit) throw new Error('pending audit not found')
    currentAuditId.value = Number(audit.id)
    auditViewVisible.value = true
    return Number(audit.id)
  })
  testActionSet('chat.seedStructuredMessages', () => {
    const now = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })
    const ts = Date.now()
    const seed: AgentMessage[] = [
      {
        id: `test-text-${ts}`,
        role: 'assistant',
        content: '我会先读取仓库上下文，再执行编码工作流，最后等待你审核合并。',
        images: [
          {
            name: 'workflow-preview.png',
            url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP8z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
            size: 128000,
          },
        ],
        files: [
          {
            name: 'change-summary.md',
            size: 2048,
            type: 'text/markdown',
            url: `/api/user_temp_file/change-summary-${ts}.md`,
          },
        ],
        timestamp: now,
      },
      {
        id: `test-tool-${ts}-1`,
        role: 'assistant',
        stage: {
          title: 'Read project context',
          status: 'success',
          success: 'Found package and route information.',
        },
        meta: {
          toolCallId: 'test-tool-call',
          toolName: 'project_read',
          label: 'project_read.context',
          detail: '{"scope":"agent-chat"}',
        },
        timestamp: now,
      },
      {
        id: `test-tool-${ts}-2`,
        role: 'assistant',
        stage: {
          title: 'programer.coder',
          status: 'success',
          success:
            '{"workflow_name":"programer.coder","logId":50,"status":"success"}',
        },
        meta: {
          toolCallId: 'test-wf-call',
          toolName: 'workflow_execute',
          label: 'workflow_execute',
          detail: '{"workflow_name":"programer.coder"}',
        },
        timestamp: now,
      },
      {
        id: `test-tool-${ts}-3`,
        role: 'assistant',
        stage: {
          title: 'Edit File',
          status: 'success',
          success: 'packages/ui/src/components/AgentChat/index.vue',
        },
        meta: {
          toolCallId: 'test-edit-call',
          toolName: 'file_edit',
          label: 'file_edit',
          detail:
            '{"path":"packages/ui/src/components/AgentChat/index.vue","content":"..."}',
        },
        timestamp: now,
      },
      {
        id: `test-tool-${ts}-4`,
        role: 'assistant',
        stage: {
          title: 'Shell Command',
          status: 'running',
        },
        meta: {
          toolCallId: 'test-shell-call',
          toolName: 'shell_execute',
          label: 'shell_execute',
          detail: '{"command":"npm run build","cwd":"/project"}',
        },
        timestamp: now,
      },
      {
        id: `test-tool-${ts}-5`,
        role: 'assistant',
        stage: {
          title: 'Deploy',
          status: 'error',
          error: 'Connection refused: ECONNREFUSED 127.0.0.1:3000',
        },
        meta: {
          toolCallId: 'test-err-call',
          toolName: 'deploy_service',
          label: 'deploy_service',
          detail: '{"target":"production","region":"us-east-1"}',
        },
        timestamp: now,
      },
      {
        id: `test-workflow-${ts}`,
        role: 'assistant',
        workflow: {
          name: 'demoWorkflow',
          title: 'Demo Workflow',
          status: 'running',
          logId: 1,
          summary: 'Running structured workflow preview.',
        },
        timestamp: now,
      },
      {
        id: `test-review-${ts}`,
        role: 'assistant',
        review: {
          id: 1,
          type: 'code',
          title: 'Demo Review',
          summary: 'Two files changed and need confirmation.',
          status: 'pending',
        },
        timestamp: now,
      },
      {
        id: `test-asks-${ts}`,
        role: 'assistant',
        content: '请选择处理方式',
        asks: [
          {
            id: 'test-asks-call',
            question: '是否继续执行？',
            options: [
              { label: '继续', value: 'continue' },
              { label: '暂停', value: 'pause' },
            ],
            optionActive: 0,
          },
        ],
        timestamp: now,
      },
      {
        id: `test-review-asks-${ts}`,
        role: 'assistant',
        content: '请审核代码变更，选择合并、取消，或直接输入修改建议。',
        asks: [
          {
            id: 'workflow:test-review:manual_review',
            question: '请审核代码变更，选择合并、取消，或直接输入修改建议。',
            options: [
              { label: '审核合并', value: 'approved' },
              { label: '取消合并', value: 'cancelled' },
            ],
            optionActive: 0,
          },
        ],
        timestamp: now,
      },
      {
        id: `test-dir-browser-${ts}`,
        role: 'assistant',
        parts: [
          {
            type: 'dirBrowser',
            workspaceHostId: -1,
            path: '/tmp',
            title: 'DirBrowser',
          },
        ],
        timestamp: now,
      },
    ]
    messages.value = normalizeAgentChatMessages([...messages.value, ...seed])
  })
  testActionSet('chat.seedWorkflowRuntimeMessages', () => {
    const now = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })
    const runId = Date.now()
    const seed: AgentMessage[] = [
      {
        id: `workflow-start-${runId}`,
        role: 'assistant',
        workflow: {
          name: 'programmer.coder',
          title: '程序员 / 编码',
          status: 'running',
          logId: 50,
        },
        timestamp: now,
      },
      {
        id: `hidden-status-${runId}`,
        role: 'assistant',
        stage: {
          title: '读取文件日志3',
          status: 'success',
          success: '/Users/mz/Downloads/test-workspace/frontend/README.md',
        },
        meta: {
          toolCallId: `hidden-status-${runId}`,
          toolName: 'workspace_host_execute',
          detail: '{"logs":["read file"]}',
        },
        timestamp: now,
      },
      {
        id: `workflow-update-${runId}`,
        role: 'assistant',
        workflow: {
          name: 'programmer.coder',
          title: '程序员 / 编码',
          status: 'success',
          logId: 50,
        },
        timestamp: now,
      },
    ]
    messages.value = seed.reduce(
      (result, item) => upsertAgentChatMessage(result, item),
      messages.value
    )
  })
  testActionSet('chat.showThinking', () => {
    const sessionId = currentSessionId.value || 1
    if (!currentSessionId.value) currentSessionId.value = sessionId
    setSessionRunningForTest(sessionId, true)
  })
})
onUnmounted(() => {
  testActionUnset('chat.openConfig')
  testActionUnset('chat.openExternalInfo')
  testActionUnset('chat.openSessions')
  testActionUnset('chat.newSession')
  testActionUnset('chat.currentSessionId')
  testActionUnset('chat.deleteConversation')
  testActionUnset('chat.getMessages')
  testActionUnset('chat.sendAndWait')
  testActionUnset('chat.openLatestAudit')
  testActionUnset('chat.seedStructuredMessages')
  testActionUnset('chat.seedWorkflowRuntimeMessages')
  testActionUnset('chat.showThinking')
})

const toolActions = computed<ToolAction[]>(() => {
  return (props.agent?.config?.chats?.toolActions ?? []) as ToolAction[]
})

const slashCommands = computed<SlashCommand[]>(() => {
  const capabilitySkills = (props.agent?.config?.capabilities as any)?.skills
  const visibleSkills = Array.isArray(capabilitySkills)
    ? capabilitySkills.includes('*')
      ? skills.value
      : skills.value.filter((skill) => capabilitySkills.includes(skill.name))
    : skills.value
  const base: SlashCommand[] = [
    {
      name: '/compact',
      title: t('agentChat.slashCompactTitle'),
      description: t('agentChat.slashCompactDesc'),
      action: 'send',
    },
    {
      name: '/new',
      title: t('agentChat.slashNewTitle'),
      description: t('agentChat.slashNewDesc'),
      action: 'newSession',
    },
  ]
  return [
    ...base,
    ...visibleSkills.map((skill) => ({
      name: `/${skill.name}`,
      title: `${t('agentChat.slashSkillTitle')} ${skill.name}`,
      description: skill.description,
      insertText: t('agentChat.slashSkillInsert', { name: skill.name }),
    })),
  ]
})

const handleChatSend = ({ content, images, files }: SendMessageData) => {
  if (!content?.trim() && (!images || images.length === 0)) return
  sendMsg(content, images, files)
  // 发送后清空当前会话的草稿
  delete draftsMap.value[currentSessionId.value]
}

const handleAnswerAsk = (payload: {
  msgId: string
  text: string
  asks?: MessageAsk[]
}) => {
  answerAsk(payload.msgId, payload.text)
  const status = resolveAuditStatusFromAskAnswer(payload)
  if (!status) return
  const auditId = findPendingAuditId()
  if (!auditId) return
  currentAuditId.value = auditId
  markAuditHandled(status, payload.text)
}

const handleNewSession = async () => {
  saveDraft(currentSessionId.value)
  chatAgentRef.value?.setInputState(null)
  await newSession()
  chatAgentRef.value?.focusInput()
  return currentSessionId.value
}

const handleSlashCommand = async (cmd: SlashCommand) => {
  if (cmd.name === '/new' || cmd.action === 'newSession') {
    await handleNewSession()
    return
  }
  if (cmd.name === '/compact') {
    handleChatSend({ content: '/compact', images: [], files: [] })
    chatAgentRef.value?.focusInput()
  }
}

const handleStop = () => {
  sendMsg('/stop')
}

const handleSwitchSession = (sessionId: number) => {
  if (sessionId === currentSessionId.value) return
  saveDraft(currentSessionId.value)
  switchSession(sessionId)
}

defineExpose({
  handleSwitchSession,
  newSession: handleNewSession,
  currentSessionId,
})
</script>

<template>
  <div class="h-full rounded-none overflow-hidden relative">
    <AgentChat
      ref="chatAgentRef"
      v-model="messages"
      :loading="loading"
      :session-running="currentSessionMsgLoading"
      :stoppable="true"
      :initial-loading="initialLoading"
      :connected="connected"
      :bot-avatar="agentAvatar || undefined"
      :bot-name="showHeader ? agentTitle : undefined"
      :placeholder="t('claw.agent.chatPlaceholder')"
      :tool-actions="toolActions"
      :slash-commands="slashCommands"
      :has-more-history="hasMoreHistory"
      :history-loading="historyLoading"
      :fetch-logs="fetchToolLogs"
      @send="handleChatSend"
      @answer-ask="handleAnswerAsk"
      @stop="handleStop"
      @load-more="loadMoreHistory"
      @new-session="handleNewSession"
      @action-view="handleActionView"
      @slash-command="handleSlashCommand"
    >
      <template v-if="showHeader" #header-actions>
        <div class="flex items-center gap-1">
          <a-button
            v-if="showSessionAction"
            type="text"
            class="inline-flex items-center gap-1"
            @click="showSessionModal = true"
          >
            <History class="w-4 h-4" aria-hidden="true" />{{
              t('claw.agent.sessionHistoryTitle')
            }}
          </a-button>
          <a-tooltip :title="t('claw.agent.settingsTitle')">
            <a-button
              type="text"
              class="inline-flex items-center"
              @click="showConfigModal = true"
            >
              <Settings class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>
          <a-dropdown
            v-if="messages.length > 0 || isExternalToolAgent"
            placement="bottomRight"
            :trigger="['click']"
          >
            <a-button
              type="text"
              class="inline-flex items-center"
              :aria-label="t('claw.agent.moreActions')"
            >
              <MoreHorizontal class="w-4 h-4" aria-hidden="true" />
            </a-button>
            <template #overlay>
              <a-menu>
                <a-menu-item
                  v-if="isExternalToolAgent"
                  key="externalInfo"
                  @click="showExternalInfoModal = true"
                >
                  <div class="flex items-center gap-2">
                    <Info class="w-4 h-4" aria-hidden="true" />
                    {{ t('claw.agent.chatExternalInfo') }}
                  </div>
                </a-menu-item>
                <a-menu-item key="copyLog" @click="copySessionLog">
                  <div class="flex items-center gap-2">
                    <ScrollText class="w-4 h-4" aria-hidden="true" />
                    {{ t('claw.agent.chatCopyLog') }}
                  </div>
                </a-menu-item>
                <a-menu-item key="clear" @click="clearMessages">
                  <div class="flex items-center gap-2 text-red-500">
                    <Trash2 class="w-4 h-4" />
                    {{ t('claw.agent.chatClearSession') }}
                  </div>
                </a-menu-item>
                <a-menu-divider />
                <a-menu-item
                  key="deleteSession"
                  @click="handleDeleteConversation"
                >
                  <div class="flex items-center gap-2 text-red-500">
                    <Trash2 class="w-4 h-4" />
                    {{ t('claw.agent.chatDeleteConversation') }}
                  </div>
                </a-menu-item>
              </a-menu>
            </template>
          </a-dropdown>
        </div>
      </template>
    </AgentChat>

    <AuditViewModal
      :open="auditViewVisible"
      :audit-id="currentAuditId"
      :status-override="currentAuditStatus"
      @close="auditViewVisible = false"
      @action="handleAuditAction"
    />

    <AgentDetailChatSessionModal
      v-model:open="showSessionModal"
      :agent-id="agentId"
      :current-session-id="currentSessionId"
      @switch="handleSwitchSession"
    />

    <AgentDetailConfigModal
      v-model:open="showConfigModal"
      :agent-id="agentId"
      :agent="agent"
      @updated="emit('updated', $event)"
    />

    <AgentDetailExternalInfoModal
      v-model:open="showExternalInfoModal"
      :agent="agent"
      :session-id="currentSessionId"
    />

    <WorkflowLogViewDialog
      ref="workflowLogViewRef"
      :allow-asks-action="false"
    />
  </div>
</template>
