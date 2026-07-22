<script setup lang="ts">
import { listChatSessions, deleteChatSession } from '@/claw/api/agentSession'
import type { ChatSession } from '@/claw/api/agentSession'
import TaskDetailModal from '@/claw/views/Task/TaskDetailModal.vue'
import { message, Modal } from 'ant-design-vue'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { testActionSet, testActionUnset } from '@/utils/test'
import AgentSessionEditModal from '@/claw/components/AgentSessionEditModal.vue'
import Plus from '~icons/lucide/plus'
import Pencil from '~icons/lucide/pencil'
import Trash2 from '~icons/lucide/trash-2'
import MessageSquare from '~icons/lucide/message-square'
import ExternalLink from '~icons/lucide/external-link'

const { t } = useI18n()

const props = withDefaults(
  defineProps<{
    agentId: number
    currentSessionId?: number
    active?: boolean
    hideNewSession?: boolean
  }>(),
  {
    currentSessionId: 0,
    active: true,
    hideNewSession: false,
  }
)

const emit = defineEmits<{
  switch: [sessionId: number]
  newSession: []
  sessionCount: [count: number]
}>()

const sessions = ref<ChatSession[]>([])
const initialLoading = ref(false)
const editModalOpen = ref(false)
const editingSession = ref<ChatSession | null>(null)
const taskDetailModalOpen = ref(false)
const selectedTaskId = ref<number | null>(null)

const getTaskId = (session: ChatSession): number | undefined => {
  return (session.data as Record<string, unknown>)?.taskId as number | undefined
}

const handleOpenTaskDetail = (session: ChatSession) => {
  const taskId = getTaskId(session)
  if (taskId) {
    selectedTaskId.value = taskId
    taskDetailModalOpen.value = true
  }
}

const fetchSessions = async () => {
  if (!props.active) return
  // 仅首次加载显示 loading，后续刷新保持列表可见
  initialLoading.value = sessions.value.length === 0
  try {
    sessions.value = await listChatSessions(props.agentId, { limit: 200 })
    emit('sessionCount', sessions.value.length)
  } catch {
    message.error(t('claw.agent.sessionLoadFailed'))
  } finally {
    initialLoading.value = false
  }
}

const formatTime = (dateStr: string) => {
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const handleSwitch = (session: ChatSession) => {
  if (session.id === props.currentSessionId) return
  emit('switch', session.id)
}

const handleNewSession = () => {
  emit('newSession')
}

const handleEdit = (session: ChatSession) => {
  editingSession.value = session
  editModalOpen.value = true
}

const handleEditUpdated = (updated: ChatSession) => {
  const idx = sessions.value.findIndex((s) => s.id === updated.id)
  if (idx !== -1) {
    sessions.value[idx] = updated
  }
}

const handleDelete = (session: ChatSession) => {
  Modal.confirm({
    title: t('claw.agent.sessionDeleteTitle'),
    content: `${t('claw.agent.sessionDeleteConfirm', {
      title: session.title || t('claw.agent.chatNewSession'),
    })}`,
    okText: t('common.delete'),
    okType: 'danger',
    cancelText: t('common.cancel'),
    async onOk() {
      try {
        await deleteChatSession(session.id)
        sessions.value = sessions.value.filter((s) => s.id !== session.id)
        emit('sessionCount', sessions.value.length)
        message.success(t('common.deleteSuccess'))
      } catch {
        message.error(t('common.deleteFailed'))
      }
    },
  })
}

watch(
  () => [props.active, props.agentId],
  () => {
    fetchSessions()
  },
  { immediate: true }
)

watch(
  () => props.currentSessionId,
  (sessionId) => {
    if (
      sessionId > 0 &&
      props.active &&
      !sessions.value.some((session) => session.id === sessionId)
    ) {
      fetchSessions()
    }
  }
)

onMounted(() => {
  testActionSet('list.refresh', () => fetchSessions())
  testActionSet('list.newSession', () => handleNewSession())
})

onUnmounted(() => {
  testActionUnset('list.refresh')
  testActionUnset('list.newSession')
})

defineExpose({ refresh: fetchSessions })
</script>

<template>
  <div
    class="h-full min-h-0 w-full min-w-0 max-w-full flex flex-col overflow-hidden bg-white dark:bg-gray-900"
  >
    <!-- New session button at top -->
    <div v-if="!hideNewSession" class="shrink-0 px-3 pt-3 pb-2">
      <a-button
        type="dashed"
        block
        class="inline-flex items-center justify-center gap-1"
        @click="handleNewSession"
      >
        <Plus class="w-4 h-4" aria-hidden="true" />
        {{ t('claw.agent.chatNewSession') }}
      </a-button>
    </div>

    <!-- 首次加载时显示 loading（无数据时） -->
    <div
      v-if="initialLoading"
      class="flex-1 flex items-center justify-center text-sm text-gray-400"
    >
      {{ t('claw.agent.loading') }}
    </div>
    <div
      v-else-if="sessions.length === 0"
      class="flex-1 flex flex-col items-center justify-center gap-3 px-4 text-gray-400 dark:text-gray-500"
    >
      <MessageSquare class="w-12 h-12" aria-hidden="true" />
      <span class="text-sm">{{ t('claw.agent.sessionEmpty') }}</span>
    </div>
    <div
      v-else
      class="flex-1 min-h-0 w-full min-w-0 overflow-y-auto overflow-x-hidden px-3 pb-3 space-y-1"
    >
      <div
        v-for="session in sessions"
        :key="session.id"
        class="group relative flex w-full min-w-0 max-w-full flex-col overflow-hidden rounded-md px-3 py-2.5 transition-colors cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800"
        :class="{
          'bg-blue-50/80 dark:bg-blue-900/20': session.id === currentSessionId,
        }"
        @click="handleSwitch(session)"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span
            class="min-w-0 flex-1 truncate text-sm font-medium"
            :class="
              session.id === currentSessionId
                ? 'text-blue-600 dark:text-blue-300'
                : 'text-gray-800 dark:text-gray-200'
            "
          >
            {{ session.title || t('claw.agent.chatNewSession') }}
          </span>
          <!-- 基于任务创建的会话，显示关联任务图标 -->
          <a-tooltip
            v-if="getTaskId(session)"
            :title="t('claw.agent.sessionViewTask')"
          >
            <a-button
              type="text"
              size="small"
              class="inline-flex items-center shrink-0 -mr-1"
              @click.stop="handleOpenTaskDetail(session)"
            >
              <ExternalLink
                class="w-3.5 h-3.5 text-blue-400 hover:text-blue-600 dark:text-blue-500 dark:hover:text-blue-300"
                aria-hidden="true"
              />
            </a-button>
          </a-tooltip>
        </div>

        <div class="mt-1 flex items-center justify-between gap-2 min-w-0">
          <div
            class="flex items-center gap-1.5 text-xs text-gray-400 dark:text-gray-500 min-w-0"
          >
            <span class="truncate">{{
              t('claw.agent.sessionMessageCount', {
                count: session.message_count,
              })
            }}</span>
            <span class="shrink-0">·</span>
            <span class="shrink-0">{{ formatTime(session.updated_at) }}</span>
          </div>

          <!-- Hover action buttons at bottom-right -->
          <div
            class="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
            @click.stop
          >
            <a-button
              type="text"
              size="small"
              class="inline-flex items-center"
              @click="handleEdit(session)"
            >
              <Pencil
                class="w-3.5 h-3.5 text-gray-400 hover:text-blue-500"
                aria-hidden="true"
              />
            </a-button>
            <a-button
              v-if="session.id !== currentSessionId"
              type="text"
              size="small"
              class="inline-flex items-center"
              @click="handleDelete(session)"
            >
              <Trash2
                class="w-3.5 h-3.5 text-gray-400 hover:text-red-500"
                aria-hidden="true"
              />
            </a-button>
          </div>
        </div>
      </div>
    </div>

    <AgentSessionEditModal
      v-model:open="editModalOpen"
      :session="editingSession"
      @updated="handleEditUpdated"
    />

    <TaskDetailModal
      v-model:open="taskDetailModalOpen"
      :task-id="selectedTaskId"
    />
  </div>
</template>
