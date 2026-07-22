<script setup lang="ts">
import AgentDetailChat from '@/claw/views/Agent/AgentDetail/AgentDetailChat.vue'
import AgentSessionList from '@/claw/components/AgentSessionList.vue'
import Bot from '~icons/lucide/bot'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { testActionSet, testActionUnset } from '@/utils/test'

const props = withDefaults(
  defineProps<{
    visible: boolean
    /** Modal 标题，通常为 "agentTitle · taskTitle" */
    title?: string
    agentId: number
    agentTitle: string
    agentAvatar?: string | null
    /** 初始显示的会话 ID，0 表示使用最近一个会话 */
    sessionId?: number
    /** 只显示指定 session 的对话，不展示左侧会话列表 */
    singleSession?: boolean
    /** Modal 宽度，未设置时根据 singleSession 自动选择 */
    width?: number | string
  }>(),
  {
    sessionId: 0,
    singleSession: false,
    width: undefined,
    title: undefined,
    agentAvatar: null,
  }
)

const emit = defineEmits<{
  (e: 'update:visible', value: boolean): void
}>()

const chatRef = ref<InstanceType<typeof AgentDetailChat>>()
const sessionListRef = ref<InstanceType<typeof AgentSessionList>>()

const chatPanelHeight = computed(() => '80vh')

const modalWidth = computed(() => {
  if (props.width) return props.width
  return props.singleSession
    ? 'var(--modal-width-default)'
    : 'var(--modal-width-large)'
})

const currentSessionId = computed(
  () => chatRef.value?.currentSessionId ?? props.sessionId ?? 0
)

const handleClose = () => emit('update:visible', false)

const handleSwitchSession = (sessionId: number) => {
  if (sessionId === currentSessionId.value) return
  chatRef.value?.handleSwitchSession(sessionId)
}

onMounted(() => {
  testActionSet('modal.openSessions', () => {
    sessionListRef.value?.refresh()
  })
  testActionSet('modal.close', () => handleClose())
})
onUnmounted(() => {
  testActionUnset('modal.openSessions')
  testActionUnset('modal.close')
})
</script>

<template>
  <a-modal
    :keyboard="false"
    :mask-closable="false"
    :open="visible"
    :footer="null"
    :width="modalWidth"
    :body-style="{ padding: '0' }"
    destroy-on-close
    @cancel="handleClose"
  >
    <template #title>
      <div class="flex items-center justify-between gap-2 pr-6">
        <div class="flex items-center gap-2 min-w-0">
          <img
            v-if="agentAvatar"
            :src="agentAvatar"
            class="w-6 h-6 rounded-full object-cover shrink-0"
            alt=""
          />
          <Bot
            v-else
            class="w-5 h-5 text-gray-400 shrink-0"
            aria-hidden="true"
          />
          <span class="truncate">{{ title ?? agentTitle }}</span>
        </div>
      </div>
    </template>
    <div
      v-if="visible"
      class="flex rounded-lg overflow-hidden"
      style="margin: 0 -20px -20px -20px"
    >
      <aside
        v-if="!singleSession"
        class="w-72 max-w-72 shrink-0 overflow-hidden border-r border-gray-100 dark:border-gray-700"
        :style="{ height: chatPanelHeight }"
      >
        <AgentSessionList
          ref="sessionListRef"
          :agent-id="agentId"
          :current-session-id="currentSessionId"
          :active="visible && !singleSession"
          @switch="handleSwitchSession"
          @new-session="chatRef?.newSession()"
        />
      </aside>
      <AgentDetailChat
        ref="chatRef"
        class="min-w-0 flex-1"
        :agent-id="agentId"
        :agent-title="agentTitle"
        :agent-avatar="agentAvatar"
        :session-id="sessionId"
        :show-header="false"
        :style="{ height: chatPanelHeight }"
        @session-created="sessionListRef?.refresh()"
        @session-title-updated="sessionListRef?.refresh()"
      />
    </div>
  </a-modal>
</template>
