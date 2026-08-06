<template>
  <div class="turn-item" :data-turn-id="turn.turnId">
    <!-- User message -->
    <MessageItem
      v-if="turn.userMessage"
      :msg="turn.userMessage"
      :bot-avatar="botAvatar"
      :fetch-logs="fetchLogs"
      :hide-workflow="hideWorkflow"
      @preview-image="$emit('preview-image', $event)"
      @preview-file="$emit('preview-file', $event)"
      @questionnaire-submit="$emit('questionnaire-submit', $event)"
      @suggest-click="$emit('suggest-click', $event)"
      @action-view="$emit('action-view', $event)"
    />

    <!-- Tool call list directly shown without summary label -->

    <AssistantTurnParts
      :messages="visibleAssistantMessages"
      :bot-avatar="botAvatar"
      :fetch-logs="fetchLogs"
      :hide-workflow="hideWorkflow"
      :show-avatar="true"
      @preview-image="$emit('preview-image', $event)"
      @preview-file="$emit('preview-file', $event)"
      @questionnaire-submit="$emit('questionnaire-submit', $event)"
      @suggest-click="$emit('suggest-click', $event)"
      @action-view="$emit('action-view', $event)"
    />

    <StatusRow
      v-if="sessionRunning"
      :connected="true"
      :session-running="true"
      :has-messages="true"
      :bot-avatar="botAvatar"
      :show-avatar="visibleAssistantMessages.length === 0"
      :compact="visibleAssistantMessages.length > 0"
    />

    <!-- Turn divider (not for streaming turns) -->
    <div
      v-if="
        !turn.isStreaming &&
        !sessionRunning &&
        (turn.userMessage || turn.assistantMessages.length > 0)
      "
      class="flex items-center gap-3 py-2 px-2"
    >
      <div class="flex-1 h-px bg-gray-100 dark:bg-gray-800"></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AssistantTurnParts from './AssistantTurnParts.vue'
import MessageItem from './MessageItem.vue'
import StatusRow from './StatusRow.vue'
import type { TurnRecord } from '../../../composables/agentChatTurn'
import type { FilePreview, MessageAsk } from '../types'
import { isAgentChatHiddenMessage } from '../../../composables/agentChatMessage'

const props = defineProps<{
  turn: TurnRecord
  botAvatar?: string
  hideWorkflow?: boolean
  sessionRunning?: boolean
  fetchLogs?: (toolCallId: string) => Promise<{
    items: any[]
    process?: any[]
    status?: string
    durationMs?: number
  }>
}>()

defineEmits<{
  (e: 'preview-image', image: any): void
  (e: 'preview-file', preview: FilePreview): void
  (e: 'action-view', data: any): void
  (
    e: 'questionnaire-submit',
    payload: { msgId: string; asks: MessageAsk[] }
  ): void
  (
    e: 'suggest-click',
    payload: { msgId: string; text: string; index: number }
  ): void
}>()

const visibleAssistantMessages = computed(() => {
  return props.turn.assistantMessages.filter(
    (item) => !isAgentChatHiddenMessage(item)
  )
})
</script>

<style scoped></style>
