<template>
  <div v-if="items.length > 0" class="flex justify-start py-2">
    <div
      v-if="showAvatar"
      data-testid="agent-chat-assistant-avatar"
      class="shrink-0 h-9 w-9 bg-white dark:bg-gray-700 rounded-full flex items-center justify-center border border-gray-100 dark:border-gray-600 overflow-hidden mt-1"
    >
      <img
        v-if="botAvatar"
        :src="botAvatar"
        class="w-full h-full object-cover"
      />
      <Bot v-else class="w-5 h-5 text-blue-500" />
    </div>
    <div
      class="assistant-turn-parts min-w-0 flex-1 space-y-1.5 text-gray-800 dark:text-gray-200"
      :class="showAvatar ? 'ml-3' : 'ml-11'"
    >
      <template v-for="item in items" :key="item.key">
        <div v-if="item.part.type === 'text'" class="assistant-text">
          <MarkdownViewer :content="item.part.text || ''" />
        </div>
        <div
          v-else-if="item.part.type === 'image'"
          class="inline-grid grid-cols-2 gap-2 max-w-md"
        >
          <img
            :src="item.part.url"
            :alt="item.part.name"
            class="w-full h-32 object-cover rounded-lg border border-gray-200 cursor-pointer"
            @click="$emit('preview-image', item.part)"
          />
        </div>
        <div
          v-else-if="item.part.type === 'file'"
          class="flex items-center gap-1.5 py-0.5"
        >
          <span
            class="inline-flex h-5 w-5 shrink-0 items-center justify-center"
          >
            <FileText class="w-4 h-4 text-slate-400" aria-hidden="true" />
          </span>
          <span
            class="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 transition-colors"
            :class="item.part.url ? 'cursor-pointer hover:underline' : ''"
            @click="openFileUrl(item.part.url)"
            >{{ item.part.name }}</span
          >
        </div>
        <PreviewButton
          v-else-if="item.part.type === 'preview'"
          :preview="{
            type: item.part.previewType,
            name: item.part.name,
            content: item.part.content,
          }"
          @click="
            $emit('preview-file', {
              type: item.part.previewType,
              name: item.part.name,
              content: item.part.content,
            } as any)
          "
        />
        <MessageItemStage
          v-else-if="item.part.type === 'stage'"
          :stage="item.part as any"
        />
        <MessageItemTool
          v-else-if="item.part.type === 'tool'"
          :stage="{
            title: item.part.label || item.part.toolName,
            status: item.part.status,
            success: item.part.paramsPreview,
          }"
          :meta="{
            toolName: item.part.toolName,
            label: item.part.label,
            toolCallId: item.part.toolCallId,
            detail: item.part.detail,
          }"
          :fetch-logs="fetchLogs"
        />
        <MessageItemWorkflow
          v-else-if="item.part.type === 'workflow' && !hideWorkflow"
          :workflow="item.part as any"
          @action-view="$emit('action-view', $event)"
        />
        <MessageItemReview
          v-else-if="item.part.type === 'review'"
          :review="{
            id: item.part.id,
            type: item.part.reviewType,
            title: item.part.title,
            summary: item.part.summary,
            status: item.part.status,
            diffStat: item.part.diffStat,
          }"
          @action-view="$emit('action-view', $event)"
        />
        <MessageItemAsk
          v-else-if="item.part.type === 'ask'"
          :asks="[item.part as any]"
          @submit="
            (asks) => $emit('questionnaire-submit', { msgId: item.msgId, asks })
          "
        />
        <ViewActionButton
          v-else-if="item.part.type === 'actionView'"
          :label="item.part.label"
          @click="$emit('action-view', item.part.data)"
        />
        <DirBrowserButton
          v-else-if="item.part.type === 'dirBrowser'"
          :workspace-host-id="Number(item.part.workspaceHostId)"
          :path="item.part.path"
          :title="item.part.title"
          :url="item.part.url"
        />
        <div
          v-else-if="item.part.type === 'suggest'"
          class="flex items-center gap-1.5 py-0.5"
        >
          <span
            class="inline-flex h-5 w-5 shrink-0 items-center justify-center"
          >
            <ChevronRight
              class="w-4 h-4"
              :class="
                item.part.checked
                  ? 'text-gray-300 dark:text-gray-600'
                  : 'text-slate-400'
              "
              aria-hidden="true"
            />
          </span>
          <span
            class="text-sm transition-colors"
            :class="
              item.part.checked
                ? 'text-gray-400 dark:text-gray-500 pointer-events-none'
                : 'text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer'
            "
            @click="
              !item.part.checked &&
              $emit('suggest-click', {
                msgId: item.msgId,
                text: item.part.text,
                index: item.partIndex,
              })
            "
            >{{ item.part.text }}</span
          >
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import Bot from '~icons/lucide/bot'
import ChevronRight from '~icons/lucide/chevron-right'
import FileText from '~icons/lucide/file-text'
import DirBrowserButton from '../../DirBrowser/Button.vue'
import MarkdownViewer from '../../MarkdownViewer.vue'
import type { AgentMessage, FilePreview, MessageAsk, Part } from '../types'
import MessageItemAsk from './MessageItemAsk.vue'
import MessageItemReview from './MessageItemReview.vue'
import MessageItemStage from './MessageItemStage.vue'
import MessageItemTool from './MessageItemTool.vue'
import MessageItemWorkflow from './MessageItemWorkflow.vue'
import PreviewButton from './PreviewButton.vue'
import ViewActionButton from './ViewActionButton.vue'

const props = defineProps<{
  messages: AgentMessage[]
  botAvatar?: string
  showAvatar?: boolean
  hideWorkflow?: boolean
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

function openFileUrl(url?: string) {
  if (url) window.open(url, '_blank')
}

function legacyParts(msg: AgentMessage): Part[] {
  if (msg.parts?.length) return msg.parts
  const parts: Part[] = []
  if (msg.content) parts.push({ type: 'text', text: msg.content })
  for (const image of msg.images ?? []) parts.push({ type: 'image', ...image })
  for (const file of msg.files ?? [])
    parts.push({ ...file, type: 'file' as const })
  if (msg.preview) {
    parts.push({
      type: 'preview',
      previewType: msg.preview.type,
      name: msg.preview.name,
      content: msg.preview.content,
    })
  }
  if (msg.stage) {
    parts.push(
      msg.meta?.toolName
        ? {
            type: 'tool',
            toolName: msg.meta.toolName,
            label: msg.meta.label,
            toolCallId: msg.meta.toolCallId,
            detail: msg.meta.detail,
            status: msg.stage.status,
            paramsPreview: msg.stage.success || msg.stage.error,
          }
        : { type: 'stage', ...msg.stage }
    )
  }
  if (msg.workflow) parts.push({ type: 'workflow', ...msg.workflow })
  if (msg.review) {
    parts.push({
      type: 'review',
      id: msg.review.id,
      reviewType: msg.review.type,
      title: msg.review.title,
      summary: msg.review.summary,
      status: msg.review.status,
      diffStat: msg.review.diffStat,
    })
  }
  if (msg.actionView) {
    parts.push({
      type: 'actionView',
      label: msg.actionView.label,
      data: msg.actionView.data,
    })
  }
  for (const ask of msg.asks ?? []) parts.push({ type: 'ask', ...ask })
  for (const suggest of msg.suggests ?? []) {
    parts.push({ type: 'suggest', ...suggest })
  }
  return parts
}

const items = computed(() => {
  return props.messages.flatMap((msg) =>
    legacyParts(msg).map((part, partIndex) => ({
      key: `${msg.id}-${partIndex}-${part.type}`,
      msgId: msg.id,
      part,
      partIndex,
    }))
  )
})
</script>

<style scoped>
.assistant-turn-parts :deep(.agent-chat-bubble) {
  max-width: 100%;
}
.assistant-text {
  font-size: 15px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}
</style>
