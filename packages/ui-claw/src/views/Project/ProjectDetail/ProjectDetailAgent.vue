<script setup lang="ts">
import { useAgentStore } from '@/claw/stores/agent'
import AgentList from '@/claw/components/AgentList.vue'
import EmptyStateTiny from '@/components/EmptyStateTiny.vue'
import type { Agent } from '@/types'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { systemWs } from '@/utils/system'
import AgentDetailChat from '@/claw/views/Agent/AgentDetail/AgentDetailChat.vue'
import AgentSessionList from '@/claw/components/AgentSessionList.vue'
import Bot from '~icons/lucide/bot'
import Loader2 from '~icons/lucide/loader-2'
import { testActionSet, testActionUnset } from '@/utils/test'

const { t } = useI18n()
const props = defineProps<{ projectId: number }>()

const {
  agents: allAgents,
  load: loadAgents,
  refresh: refreshAgents,
} = useAgentStore()
const agents = computed(() =>
  allAgents.value.filter((a) => a.projectId === props.projectId)
)
const selectedAgent = ref<Agent | null>(null)
const loading = ref(false)
const chatRef = ref<InstanceType<typeof AgentDetailChat>>()
const sessionListRef = ref<InstanceType<typeof AgentSessionList>>()
const sessionSidebarVisible = ref(true)

const currentSessionId = computed(() => chatRef.value?.currentSessionId ?? 0)

onMounted(async () => {
  loading.value = true
  try {
    await loadAgents()
    if (agents.value.length > 0) selectedAgent.value = agents.value[0]
  } finally {
    loading.value = false
  }
  systemWs.on('claw:agent:updated', onAgentUpdated)
  testActionSet('agents.refresh', () => refreshAgents())
  testActionSet('agents.selectFirst', () => {
    if (agents.value.length > 0) selectedAgent.value = agents.value[0]
  })
  testActionSet('agents.selectByTitle', async (title: string) => {
    await refreshAgents()
    const agent = agents.value.find(
      (item) => item.title === title || item.config.name === title
    )
    if (!agent) throw new Error(`agent not found: ${title}`)
    selectedAgent.value = agent
    return agent
  })
})

onUnmounted(() => {
  systemWs.off('claw:agent:updated', onAgentUpdated)
  testActionUnset('agents.refresh')
  testActionUnset('agents.selectFirst')
  testActionUnset('agents.selectByTitle')
})

async function onAgentUpdated() {
  await refreshAgents()
}

function handleAgentUpdated(patch: Partial<Agent>) {
  if (selectedAgent.value) Object.assign(selectedAgent.value, patch)
}

function handleSwitchSession(sessionId: number) {
  chatRef.value?.handleSwitchSession(sessionId)
}
</script>

<template>
  <div
    class="flex h-full overflow-hidden"
    style="max-height: calc(100vh - 130px)"
  >
    <!-- 左侧 Agent 列表 -->
    <div
      class="hidden md:flex w-52 shrink-0 bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 flex-col overflow-hidden"
    >
      <div
        v-if="loading"
        class="flex-1 flex flex-col items-center justify-center gap-2 p-3"
      >
        <Loader2
          class="w-5 h-5 animate-spin text-primary-500"
          aria-hidden="true"
        />
        <span class="text-sm text-gray-400">{{ t('common.loading') }}</span>
      </div>
      <div
        v-else-if="agents.length === 0"
        class="flex-1 flex flex-col justify-center"
      >
        <EmptyStateTiny
          :description="t('claw.project.agentEmpty')"
          :icon="Bot"
        />
      </div>
      <AgentList
        v-else
        :agents="agents"
        :selected-id="selectedAgent?.id"
        @select="selectedAgent = $event"
      />
    </div>

    <!-- 会话历史列表 -->
    <Transition name="slide">
      <div
        v-if="selectedAgent && sessionSidebarVisible"
        key="session-list"
        class="w-64 max-w-64 shrink-0 border-r border-gray-100 dark:border-gray-700 bg-white dark:bg-gray-900 overflow-hidden hidden lg:flex"
      >
        <AgentSessionList
          ref="sessionListRef"
          class="w-full min-w-0 shrink-0"
          :agent-id="Number(selectedAgent.id)"
          :current-session-id="currentSessionId"
          :active="!loading"
          @switch="handleSwitchSession"
          @new-session="chatRef?.newSession()"
        />
      </div>
    </Transition>

    <!-- 右侧聊天区 -->
    <div class="flex-1 min-w-0">
      <AgentDetailChat
        v-if="selectedAgent"
        ref="chatRef"
        :key="String(selectedAgent.id)"
        :agent-id="Number(selectedAgent.id)"
        :agent-title="selectedAgent.title"
        :agent-avatar="selectedAgent.avatar ?? null"
        :agent="selectedAgent"
        :show-session-action="false"
        :session-sidebar-visible="sessionSidebarVisible"
        @toggle-session-sidebar="sessionSidebarVisible = !sessionSidebarVisible"
        @session-created="sessionListRef?.refresh()"
        @session-title-updated="sessionListRef?.refresh()"
        @updated="handleAgentUpdated"
      />
      <EmptyStateTiny
        v-else
        :description="t('claw.project.agentEmpty')"
        :icon="Bot"
        class="h-full"
      />
    </div>
  </div>
</template>

<style scoped>
/* 会话列表滑入/滑出动画 */
.slide-enter-active {
  transition:
    transform 0.3s cubic-bezier(0.4, 0, 0.2, 1),
    opacity 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}
.slide-leave-active {
  transition:
    transform 0.25s cubic-bezier(0.4, 0, 0.2, 1),
    opacity 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}
.slide-enter-from {
  transform: translateX(-100%);
  opacity: 0;
}
.slide-leave-to {
  transform: translateX(-100%);
  opacity: 0;
}
</style>
