<script setup lang="ts">
import AgentChat from '@/components/AgentChat/index.vue'
import type {
  AgentMessage,
  SendMessageData,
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
import MoreHorizontal from '~icons/lucide/more-horizontal'
import ScrollText from '~icons/lucide/scroll-text'
import Settings from '~icons/lucide/settings'
import Trash2 from '~icons/lucide/trash-2'
import AgentDetailChatSessionModal from './AgentDetailChatSessionModal.vue'
import AgentDetailConfigModal from './AgentDetailConfigModal.vue'
import AuditViewModal from '@/claw/components/AuditViewModal.vue'
import WorkflowLogViewDialog from '@/claw/views/Workflow/WorkflowLogViewDialog.vue'
import apiClient from '@/claw/api/client'
import {
  getChatSessionLogUrl,
  deleteChatSession,
} from '@/claw/api/agentSession'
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
  authenticated,
  messages,
  hasMoreHistory,
  historyLoading,
  currentSessionId,
  currentSessionMsgLoading,
  connect,
  sendMsg,
  loadHistory,
  loadMoreHistory,
  clearMessages,
  resetSession,
  newSession,
  switchSession,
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
const auditViewVisible = ref(false)
const currentAuditId = ref<number | null>(null)
const workflowLogViewRef = ref<InstanceType<typeof WorkflowLogViewDialog>>()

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
  messages.value = messages.value.map((item) => {
    const next = { ...item }
    if (next.review?.id === currentAuditId.value) {
      next.review = { ...next.review, status }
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
    if (next.asks?.length && next.asks.some((ask) => !ask.optionSelected)) {
      next.asks = next.asks.map((ask) => ({
        ...ask,
        optionSelected: ask.optionSelected ?? answerText,
        optionActive: ask.optionActive > 0 ? ask.optionActive : 0,
      }))
    }
    return next
  })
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
      const answerText = t('claw.agent.chatApproveMerge')
      sendMsg(answerText)
      markAuditHandled('approved', answerText)
    } else if (payload.type === 'cancel') {
      const answerText = t('claw.agent.chatCancelMerge')
      sendMsg(answerText)
      markAuditHandled('cancelled', answerText)
    } else if (payload.type === 'continue') {
      const rejectMessage = payload.message ?? ''
      const answerText = `${t('claw.agent.chatContinueModify')}：${rejectMessage}`
      sendMsg(answerText)
      markAuditHandled('rejected', answerText)
    }
    refreshCurrentHistory()
  } catch {
    message.error(t('claw.agent.operationFailed'))
  }
}

onMounted(() => {
  connect()
  testActionSet('chat.openConfig', () => {
    showConfigModal.value = true
  })
  testActionSet('chat.openSessions', () => {
    showSessionModal.value = true
  })
  testActionSet('chat.newSession', () => {
    return handleNewSession()
  })
  testActionSet('chat.currentSessionId', () => currentSessionId.value)
  testActionSet('chat.deleteConversation', () => handleDeleteConversation())
  testActionSet('chat.sendAndWait', async (text: string) => {
    const authStart = Date.now()
    while (!authenticated.value && Date.now() - authStart < 15_000) {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    if (!authenticated.value)
      throw new Error('agent chat websocket auth timeout')

    const marker = String(text)
    handleChatSend({ content: text, images: [], files: [] })
    const start = Date.now()
    let userMessageSeen = false
    while (Date.now() - start < 180_000) {
      const userIndex = messages.value.findIndex(
        (item) => item.role === 'user' && item.content === marker
      )
      if (userIndex >= 0) userMessageSeen = true
      if (userMessageSeen) {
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
    const seed: AgentMessage[] = [
      {
        id: `test-tool-${Date.now()}`,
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
        id: `test-workflow-${Date.now()}`,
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
        id: `test-review-${Date.now()}`,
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
        id: `test-asks-${Date.now()}`,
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
            optionActive: -1,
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
    const auditId = Date.now()
    const seed: AgentMessage[] = [
      {
        id: `workflow-start-${auditId}`,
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
        id: `hidden-status-${auditId}`,
        role: 'assistant',
        stage: {
          title: '读取文件日志3',
          status: 'success',
          success: '/Users/mz/Downloads/test-workspace/frontend/README.md',
        },
        meta: {
          toolCallId: `hidden-status-${auditId}`,
          toolName: 'workspace_host_execute',
          detail: '{"logs":["read file"]}',
        },
        timestamp: now,
      },
      {
        id: `audit-review-${auditId}`,
        role: 'assistant',
        content: '代码变更已提交审核，请选择：',
        review: {
          id: auditId,
          type: 'code',
          title: '查看代码变更',
          summary: '代码审核 Audit #28',
          status: 'pending',
        },
        actionView: {
          label: '查看代码变更',
          data: { auditId, status: 'pending' },
        },
        timestamp: now,
      },
      {
        id: `audit-action-${auditId}`,
        role: 'assistant',
        content: '代码变更已提交审核，请选择：',
        actionView: {
          label: '查看代码变更',
          data: { auditId, status: 'pending' },
        },
        timestamp: now,
      },
      {
        id: `workflow-update-${auditId}`,
        role: 'assistant',
        workflow: {
          name: 'programmer.coder',
          title: '程序员 / 编码',
          status: 'success',
          logId: 50,
        },
        timestamp: now,
      },
      {
        id: `workflow-merger-${auditId}`,
        role: 'assistant',
        workflow: {
          name: 'programmer.merger',
          title: '程序员 / 合并',
          status: 'success',
          logId: 51,
        },
        timestamp: now,
      },
    ]
    messages.value = seed.reduce(
      (result, item) => upsertAgentChatMessage(result, item),
      messages.value
    )
  })
})
onUnmounted(() => {
  testActionUnset('chat.openConfig')
  testActionUnset('chat.openSessions')
  testActionUnset('chat.newSession')
  testActionUnset('chat.currentSessionId')
  testActionUnset('chat.deleteConversation')
  testActionUnset('chat.sendAndWait')
  testActionUnset('chat.openLatestAudit')
  testActionUnset('chat.seedStructuredMessages')
  testActionUnset('chat.seedWorkflowRuntimeMessages')
})

const toolActions = computed<ToolAction[]>(() => {
  return (props.agent?.config?.chats?.toolActions ?? []) as ToolAction[]
})

const handleChatSend = ({ content, images, files }: SendMessageData) => {
  if (!content?.trim() && (!images || images.length === 0)) return
  sendMsg(content, images, files)
  // 发送后清空当前会话的草稿
  delete draftsMap.value[currentSessionId.value]
}

const handleNewSession = () => {
  saveDraft(currentSessionId.value)
  chatAgentRef.value?.setInputState(null)
  resetSession()
  return currentSessionId.value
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
      :bot-avatar="agentAvatar || undefined"
      :bot-name="showHeader ? agentTitle : undefined"
      :placeholder="t('claw.agent.chatPlaceholder')"
      :tool-actions="toolActions"
      :has-more-history="hasMoreHistory"
      :history-loading="historyLoading"
      :fetch-logs="fetchToolLogs"
      @send="handleChatSend"
      @stop="handleStop"
      @load-more="loadMoreHistory"
      @new-session="handleNewSession"
      @action-view="handleActionView"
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
            v-if="messages.length > 0"
            placement="bottomRight"
            :trigger="['click']"
          >
            <a-button type="text" class="inline-flex items-center">
              <MoreHorizontal class="w-4 h-4" aria-hidden="true" />
            </a-button>
            <template #overlay>
              <a-menu>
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

    <WorkflowLogViewDialog
      ref="workflowLogViewRef"
      :allow-asks-action="false"
    />
  </div>
</template>
