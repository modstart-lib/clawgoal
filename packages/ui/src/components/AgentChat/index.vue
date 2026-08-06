<template>
  <div
    ref="chatContainerEl"
    class="agent-chat-container relative flex flex-col h-full bg-[#f3f4f6] dark:bg-gray-900 overflow-hidden font-sans"
  >
    <!-- Header -->
    <div
      v-if="props.botName"
      class="flex items-center justify-between px-4 py-2.5 bg-white dark:bg-gray-800 border-b border-gray-100 dark:border-gray-700 shrink-0"
    >
      <div class="flex items-center gap-2">
        <slot name="header-prefix" />
        <img
          v-if="props.botAvatar"
          :src="props.botAvatar"
          class="w-7 h-7 rounded-full object-cover shrink-0"
        />
        <Bot v-else class="w-5 h-5 text-blue-500 shrink-0" />
        <span
          class="text-sm font-semibold text-gray-800 dark:text-gray-200 truncate"
          >{{ props.botName }}</span
        >
      </div>
      <slot name="header-actions">
        <a-dropdown
          :get-popup-container="getPopupContainer"
          placement="bottomRight"
          :trigger="['hover']"
        >
          <a-button type="text" class="inline-flex items-center" @click.stop>
            <MoreHorizontal class="w-4 h-4" aria-hidden="true" />
          </a-button>
          <template #overlay>
            <a-menu>
              <a-menu-item key="newSession" @click="handleNewSession">
                <div class="flex items-center gap-2">
                  <Plus class="w-4 h-4" />
                  {{ t('agentChat.newSession') }}
                </div>
              </a-menu-item>
              <a-menu-item key="sessions" @click="handleSessions">
                <div class="flex items-center gap-2">
                  <History class="w-4 h-4" />
                  {{ t('agentChat.sessions') }}
                </div>
              </a-menu-item>
              <slot name="menu-extra" />
              <a-menu-divider />
              <a-menu-item key="clearMessages" @click="handleClearMessages">
                <div class="flex items-center gap-2 text-red-500">
                  <Trash2 class="w-4 h-4" />
                  {{ t('agentChat.clearMessages') }}
                </div>
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </slot>
    </div>

    <!-- 消息列表（虚拟滚动） -->
    <div
      ref="messagesContainer"
      data-testid="agent-chat-message-list"
      class="flex-1 overflow-y-auto px-4 py-4 relative"
    >
      <!-- 初始加载状态 -->
      <div
        v-if="showInitialLoading"
        class="flex flex-col items-center justify-center h-full gap-3 text-gray-400 dark:text-gray-500"
      >
        <span class="relative flex h-8 w-8">
          <span
            class="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary-400 opacity-50"
          ></span>
          <span
            class="relative inline-flex rounded-full h-8 w-8 bg-primary"
          ></span>
        </span>
        <span class="text-sm">{{ t('agentChat.loading') }}</span>
      </div>

      <!-- 无消息空状态 -->
      <div
        v-else-if="
          !showInitialLoading && messages.length === 0 && !props.sessionRunning
        "
        class="flex flex-col items-center justify-center h-full text-center px-6 select-none"
      >
        <Inbox class="w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" />
        <div class="space-y-1.5">
          <div class="text-base font-semibold text-gray-800 dark:text-gray-200">
            {{ t('agentChat.noMessages') }}
          </div>
          <div class="text-sm text-gray-400 dark:text-gray-500 max-w-60">
            {{ t('agentChat.noMessagesDesc') }}
          </div>
        </div>
      </div>

      <!-- 消息内容（含虚拟滚动） -->
      <template
        v-if="messages.length > 0 || props.sessionRunning || !props.connected"
      >
        <div class="max-w-3xl mx-auto w-full">
          <!-- 加载更多历史消息按钮 -->
          <div
            v-if="!props.initialLoading && (hasMoreHistory || historyLoading)"
            class="flex justify-center py-2"
          >
            <button
              v-if="hasMoreHistory && !historyLoading"
              class="text-sm text-blue-500 hover:text-blue-700 px-4 py-1.5 rounded-full border border-blue-200 hover:border-blue-400 bg-white dark:bg-gray-800 dark:border-gray-600 dark:text-blue-400 transition-colors"
              @click="emit('loadMore')"
            >
              {{ t('agentChat.loadMoreHistory') }}
            </button>
            <div
              v-else-if="historyLoading"
              class="flex items-center gap-2 text-sm text-gray-400 dark:text-gray-500"
            >
              <span class="relative flex h-2 w-2">
                <span
                  class="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary-400 opacity-75"
                ></span>
                <span
                  class="relative inline-flex rounded-full h-2 w-2 bg-primary"
                ></span>
              </span>
              {{ t('agentChat.loading') }}
            </div>
          </div>

          <!-- Turn list (waterfall layout with single avatar per turn) -->
          <TurnItem
            v-for="(turn, index) in turns"
            :key="turn.turnId"
            :turn="turn"
            :bot-avatar="botAvatar"
            :fetch-logs="fetchLogs"
            :hide-workflow="hideWorkflowMessages"
            :session-running="
              props.sessionRunning && index === turns.length - 1
            "
            @preview-image="previewImage"
            @preview-file="handlePreviewFile"
            @questionnaire-submit="handleQuestionnaireSubmit"
            @suggest-click="handleSuggestClick"
            @action-view="(data) => emit('action-view', data)"
          />

          <!-- StatusRow: AI 处理状态 -->
          <StatusRow
            v-if="
              !props.connected || (props.sessionRunning && turns.length === 0)
            "
            :connected="props.connected"
            :session-running="props.sessionRunning && turns.length === 0"
            :has-messages="messages.length > 0"
            :bot-avatar="botAvatar"
          />
          <div class="h-2"></div>
        </div>
      </template>
    </div>

    <!-- 底部输入栏 -->
    <InputArea
      ref="inputAreaRef"
      :loading="isLoading || props.sessionRunning"
      :stoppable="stoppable"
      :placeholder="placeholder"
      :max-file-size="maxFileSize"
      :max-image-size="maxImageSize"
      :tool-actions="toolActions"
      :slash-commands="slashCommands"
      :modal-container="chatContainerEl"
      @send="handleSend"
      @stop="emit('stop')"
      @slash-command="emit('slash-command', $event)"
    />

    <!-- 图片预览模态框 -->
    <AgentChatImagesPreviewModal
      v-model:visible="imagePreviewVisible"
      :image="previewingImage"
    />

    <!-- 文件预览弹窗 -->
    <AgentChatPreviewModal
      v-model:visible="previewModalVisible"
      :preview="currentPreview"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Bot from '~icons/lucide/bot'
import Inbox from '~icons/lucide/inbox'
import MoreHorizontal from '~icons/lucide/more-horizontal'
import Plus from '~icons/lucide/plus'
import Trash2 from '~icons/lucide/trash-2'
import History from '~icons/lucide/history'
import AgentChatImagesPreviewModal from './components/AgentChatImagesPreviewModal.vue'
import AgentChatPreviewModal from './components/AgentChatPreviewModal.vue'
import InputArea from './components/InputArea.vue'
import TurnItem from './components/TurnItem.vue'
import StatusRow from './components/StatusRow.vue'
import { getDemoMessages } from './demo'
import { partitionTurns } from '../../composables/agentChatTurn'
import type { TurnRecord } from '../../composables/agentChatTurn'
import type {
  AgentMessage,
  AgentMessageMeta,
  FilePreview,
  MessageAsk,
  SlashCommand,
  ToolAction,
} from './types'

const { t } = useI18n()

// Define props with TS types
interface Props {
  modelValue?: AgentMessage[]
  loading?: boolean
  stoppable?: boolean
  botAvatar?: string
  botName?: string
  placeholder?: string
  maxFileSize?: number
  maxImageSize?: number
  demo?: boolean
  toolActions?: ToolAction[]
  slashCommands?: SlashCommand[]
  hasMoreHistory?: boolean
  historyLoading?: boolean
  initialLoading?: boolean
  hideWorkflowMessages?: boolean
  /** Whether the current session is running on the backend (driven by WS) */
  sessionRunning?: boolean
  /** Whether WebSocket is connected */
  connected?: boolean
  /** 获取工具日志的函数，由外部（claw）注入 */
  fetchLogs?: (toolCallId: string) => Promise<{
    items: any[]
    process?: any[]
    status?: string
    durationMs?: number
  }>
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: () => [],
  loading: false,
  stoppable: false,
  botAvatar: undefined,
  botName: undefined,
  placeholder: 'How can we help you today?',
  maxFileSize: 10,
  maxImageSize: 5,
  demo: false,
  toolActions: () => [],
  slashCommands: () => [],
  hasMoreHistory: false,
  historyLoading: false,
  initialLoading: false,
  hideWorkflowMessages: false,
  sessionRunning: false,
  connected: true,
  fetchLogs: undefined,
})

const emit = defineEmits<{
  (e: 'update:modelValue', value: AgentMessage[]): void
  (
    e: 'send',
    data: {
      content: string
      images: any[]
      files: any[]
      meta?: AgentMessageMeta
    }
  ): void
  (
    e: 'answer-ask',
    payload: { msgId: string; text: string; asks?: MessageAsk[] }
  ): void
  (
    e: 'questionnaire-submit',
    payload: { msgId: string; asks: MessageAsk[] }
  ): void
  (e: 'loadMore'): void
  (e: 'clear'): void
  (e: 'new-session'): void
  (e: 'sessions'): void
  (e: 'stop'): void
  (e: 'action-view', data: any): void
  (e: 'slash-command', command: SlashCommand): void
}>()

// computed shim for messages
const messages = computed({
  get: () => {
    if (props.demo) {
      return getDemoMessages()
    }
    return props.modelValue
  },
  set: (value) => emit('update:modelValue', value),
})

// Turn-partitioned message list (OpenChamber style)
const turns = computed<TurnRecord[]>(() => {
  return partitionTurns(messages.value)
})

// State (MUST be declared before useVirtualizer)
const isLoading = computed(() => props.loading)
const showInitialLoading = computed(
  () => props.initialLoading && messages.value.length === 0
)
const chatContainerEl = ref<HTMLElement | null>(null)
const getPopupContainer = () => chatContainerEl.value ?? document.body
const messagesContainer = ref<HTMLElement | null>(null)
const inputAreaRef = ref<InstanceType<typeof InputArea> | null>(null)

const imagePreviewVisible = ref(false)
const previewingImage = ref<any>(null)

const previewModalVisible = ref(false)
const currentPreview = ref<FilePreview | null>(null)

// 乐观更新替代了 internalMsgLoading：用户消息即时显示，无需 loading 状态

const scrollToBottom = (behavior: 'smooth' | 'instant' | 'auto' = 'smooth') => {
  nextTick(() => {
    if (messagesContainer.value) {
      messagesContainer.value.scrollTo({
        top: messagesContainer.value.scrollHeight,
        behavior,
      })
    }
  })
}

// Auto-scroll to bottom when new messages arrive
watch(
  () => turns.value.length,
  (_newLen, oldLen) => {
    if (oldLen > 0 && _newLen > oldLen) {
      nextTick(() => {
        scrollToBottom()
      })
    }
  }
)

// Scroll to bottom on initial load complete
watch(
  () => props.initialLoading,
  (val) => {
    if (!val) {
      nextTick(() => {
        scrollToBottom('instant')
      })
    }
  }
)

const previewImage = (image: any) => {
  previewingImage.value = image
  imagePreviewVisible.value = true
}

const handlePreviewFile = (preview: FilePreview) => {
  currentPreview.value = preview
  previewModalVisible.value = true
}

const handleSend = (data: {
  content: string
  images: any[]
  files: any[]
  meta?: AgentMessageMeta
}) => {
  emit('send', data)
}

const handleClearMessages = () => {
  emit('clear')
}

const handleNewSession = () => {
  emit('new-session')
}

const handleSessions = () => {
  emit('sessions')
}

const handleQuestionnaireSubmit = (payload: {
  msgId: string
  asks: MessageAsk[]
}) => {
  const msgIndex = messages.value.findIndex((m) => m.id === payload.msgId)
  if (msgIndex !== -1) {
    messages.value[msgIndex].asks = payload.asks
  }

  const content = payload.asks
    .map((ask) => (ask as any).answerValue ?? ask.optionSelected)
    .join('\n')

  emit('answer-ask', {
    msgId: payload.msgId,
    text: content,
    asks: payload.asks,
  })
}

const handleSuggestClick = (payload: {
  msgId: string
  text: string
  index: number
}) => {
  const msgIndex = messages.value.findIndex((m) => m.id === payload.msgId)
  if (msgIndex !== -1 && messages.value[msgIndex].suggests) {
    const suggests = [...(messages.value[msgIndex].suggests ?? [])]
    suggests[payload.index] = { ...suggests[payload.index]!, checked: true }
    messages.value[msgIndex] = { ...messages.value[msgIndex], suggests }
  }
  handleSend({ content: payload.text, images: [], files: [] })
}

defineExpose({
  scrollToBottom: () => scrollToBottom('instant'),
  clearInput: () => {
    inputAreaRef.value?.clearInput()
  },
  getInputState: () => inputAreaRef.value?.getState(),
  setInputState: (state: any) => inputAreaRef.value?.setState(state),
  focusInput: () => inputAreaRef.value?.focusInput(),
})
</script>

<style scoped>
.agent-chat-container {
  /* Container styles */
}

/* Custom Scrollbar for messages */
::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

::-webkit-scrollbar-track {
  background: transparent;
}

::-webkit-scrollbar-thumb {
  background: #e5e7eb;
  border-radius: 3px;
}

::-webkit-scrollbar-thumb:hover {
  background: #d1d5db;
}
</style>
