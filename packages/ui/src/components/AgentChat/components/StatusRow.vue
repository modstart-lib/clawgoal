<template>
  <div
    v-if="!connected || sessionRunning"
    data-testid="agent-chat-status-row"
    class="flex items-start justify-start py-1"
    :class="compact ? 'pt-0 pb-1' : ''"
  >
    <div
      v-if="sessionRunning && showAvatar"
      data-testid="agent-chat-status-avatar"
      class="shrink-0 h-9 w-9 bg-white dark:bg-gray-700 rounded-full flex items-center justify-center border border-gray-100 dark:border-gray-600 overflow-hidden mt-1"
    >
      <img
        v-if="botAvatar"
        :src="botAvatar"
        class="w-full h-full object-cover"
      />
      <Bot v-else class="w-5 h-5 text-blue-500" />
    </div>
    <!-- Connection status -->
    <div
      v-if="!connected"
      class="flex items-center gap-1.5 text-xs text-gray-400 dark:text-gray-500 ml-12"
    >
      <span class="relative flex h-2 w-2">
        <span
          class="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-400 opacity-75"
        ></span>
        <span
          class="relative inline-flex rounded-full h-2 w-2 bg-yellow-500"
        ></span>
      </span>
      <span>{{ t('agentChat.statusConnecting') }}</span>
    </div>

    <!-- AI thinking status -->
    <div
      v-else-if="sessionRunning"
      class="flex items-center gap-1.5 text-xs text-gray-400 dark:text-gray-500"
      :class="[showAvatar ? 'ml-3 mt-2' : 'ml-12 mt-0', compact ? 'mt-0' : '']"
    >
      <span class="relative flex h-2 w-2">
        <span
          class="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary-400 opacity-75"
        ></span>
        <span
          class="relative inline-flex rounded-full h-2 w-2 bg-primary"
        ></span>
      </span>
      <span>{{ t('agentChat.stageThinking') }}</span>
    </div>

    <!-- Idle status: hidden in chat area -->
  </div>
</template>

<script setup lang="ts">
import Bot from '~icons/lucide/bot'
import { useI18n } from 'vue-i18n'

withDefaults(
  defineProps<{
    connected: boolean
    sessionRunning: boolean
    hasMessages: boolean
    botAvatar?: string
    showAvatar?: boolean
    compact?: boolean
  }>(),
  {
    showAvatar: true,
    compact: false,
  }
)

const { t } = useI18n()
</script>
