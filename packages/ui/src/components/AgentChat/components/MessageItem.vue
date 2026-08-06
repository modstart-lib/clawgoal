<template>
  <div
    v-if="!isHiddenMessage"
    class="flex w-full"
    :class="
      msg.type === 'newSession'
        ? 'justify-center'
        : msg.role === 'user'
          ? 'justify-end'
          : 'justify-start'
    "
  >
    <!-- New Session Divider -->
    <div
      v-if="msg.type === 'newSession'"
      class="flex items-center gap-3 w-full py-1"
    >
      <div class="flex-1 h-px bg-gray-200 dark:bg-gray-700"></div>
      <span
        class="text-xs text-gray-400 dark:text-gray-500 whitespace-nowrap select-none"
        >{{ t('agentChat.newSession') }}</span
      >
      <div class="flex-1 h-px bg-gray-200 dark:bg-gray-700"></div>
    </div>

    <!-- Parts-based rendering (new model) -->
    <template v-else-if="msg.parts && msg.parts.length > 0">
      <!-- User message -->
      <div
        v-if="msg.role === 'user'"
        class="flex flex-row-reverse max-w-[85%] items-end gap-2"
      >
        <div
          class="p-2 bg-blue-50 text-gray-800 rounded-2xl rounded-tr-none border border-blue-100 text-[15px] leading-relaxed break-words whitespace-pre-wrap"
        >
          <template v-for="(part, pIdx) in msg.parts" :key="pIdx">
            <div v-if="part.type === 'text'">
              {{ part.text }}
            </div>
            <div
              v-else-if="part.type === 'image'"
              class="flex flex-wrap gap-2 mt-2 justify-end"
            >
              <div class="relative group">
                <img
                  :src="part.url"
                  :alt="part.name"
                  class="w-32 h-32 object-cover rounded-lg border border-blue-200 cursor-pointer hover:opacity-90 transition"
                  @click="$emit('preview-image', part)"
                />
              </div>
            </div>
            <span
              v-else-if="part.type === 'file'"
              class="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 cursor-pointer transition-colors text-sm mt-1"
              @click.stop="downloadFile({ name: part.name, url: part.url })"
            >
              <FileText class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span class="hover:underline">{{ part.name }}</span>
            </span>
          </template>
        </div>
      </div>

      <!-- Assistant message -->
      <div v-else class="flex max-w-[85%] items-start gap-3">
        <div
          v-if="showAvatar !== false"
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
          class="flex flex-col gap-1 min-w-0"
          :class="{ 'ml-11': showAvatar === false }"
        >
          <div
            :class="[
              'agent-chat-bubble',
              'overflow-hidden',
              assistantBubbleClass,
            ]"
          >
            <template v-for="(part, pIdx) in msg.parts" :key="pIdx">
              <!-- Text part -->
              <div v-if="part.type === 'text'" class="overflow-hidden">
                <MarkdownViewer :content="part.text" />
              </div>

              <!-- Image part -->
              <div
                v-else-if="part.type === 'image'"
                class="grid grid-cols-2 gap-2 my-2"
              >
                <div class="relative group">
                  <img
                    :src="part.url"
                    :alt="part.name"
                    class="w-full h-32 object-cover rounded-lg border border-gray-200 cursor-pointer hover:opacity-90 transition"
                    @click="$emit('preview-image', part)"
                  />
                  <div
                    class="absolute top-1 right-1 bg-white/90 rounded px-2 py-0.5 text-[10px] text-gray-600 backdrop-blur-sm"
                  >
                    {{ part.name }}
                  </div>
                </div>
              </div>

              <!-- File part -->
              <span
                v-else-if="part.type === 'file'"
                class="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer transition-colors text-sm my-1"
                @click.stop="downloadFile({ name: part.name, url: part.url })"
              >
                <FileText class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span class="hover:underline">{{ part.name }}</span>
              </span>

              <!-- Preview part -->
              <PreviewButton
                v-else-if="part.type === 'preview'"
                :preview="{
                  type: part.previewType,
                  name: part.name,
                  content: part.content,
                }"
                class="my-2"
                @click="
                  $emit('preview-file', {
                    type: part.previewType,
                    name: part.name,
                    content: part.content,
                  } as any)
                "
              />

              <!-- Stage part -->
              <MessageItemStage
                v-else-if="part.type === 'stage'"
                :stage="{
                  title: part.title,
                  status: part.status,
                  success: part.success,
                  error: part.error,
                }"
                :class="{ 'mt-3': hasTextBefore(pIdx) }"
              />

              <!-- Tool card part -->
              <MessageItemTool
                v-else-if="part.type === 'tool'"
                :stage="{
                  title: part.label || part.toolName,
                  status: part.status,
                  success: part.paramsPreview,
                }"
                :meta="{
                  toolName: part.toolName,
                  label: part.label,
                  toolCallId: (part as any).toolCallId,
                }"
                :fetch-logs="fetchLogs"
                :class="{ 'mt-3': hasTextBefore(pIdx) }"
              />

              <!-- Workflow card part -->
              <MessageItemWorkflow
                v-else-if="part.type === 'workflow' && !hideWorkflow"
                :workflow="{
                  name: part.name,
                  title: part.title,
                  status: part.status,
                  logId: part.logId,
                  inputs: part.inputs,
                  summary: part.summary,
                }"
                :class="{ 'mt-3': hasTextBefore(pIdx) }"
                @action-view="$emit('action-view', $event)"
              />

              <!-- Review card part -->
              <MessageItemReview
                v-else-if="part.type === 'review'"
                :review="{
                  id: part.id,
                  type: part.reviewType,
                  title: part.title,
                  summary: part.summary,
                  status: part.status,
                  diffStat: part.diffStat,
                }"
                :class="{ 'mt-3': hasTextBefore(pIdx) }"
                @action-view="$emit('action-view', $event)"
              />

              <!-- Action view button -->
              <ViewActionButton
                v-else-if="part.type === 'actionView'"
                :label="part.label"
                :class="{
                  'mt-1': hasNonTextBefore(pIdx),
                  'mt-2': !hasNonTextBefore(pIdx) && hasTextBefore(pIdx),
                }"
                @click="$emit('action-view', part.data)"
              />

              <DirBrowserButton
                v-else-if="part.type === 'dirBrowser'"
                :workspace-host-id="Number(part.workspaceHostId)"
                :path="part.path"
                :title="part.title"
                :url="part.url"
              />

              <MessageItemAsk
                v-else-if="part.type === 'ask'"
                :asks="[part as any]"
                @submit="handleQuestionnaireSubmit"
              />
            </template>

            <!-- Suggest parts rendered after all other parts -->
          </div>

          <!-- Suggest quick reply buttons (rendered outside bubble if present) -->
          <div
            v-if="suggestParts.length > 0"
            class="flex flex-col gap-1.5 mt-2"
          >
            <span
              v-for="(s, sIdx) in suggestParts"
              :key="sIdx"
              class="inline-flex items-center gap-1.5 text-sm transition-colors w-fit"
              :class="
                s.checked
                  ? 'text-gray-400 dark:text-gray-500 pointer-events-none'
                  : 'text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer'
              "
              @click="!s.checked && handleSuggestClick(sIdx, s.text)"
            >
              <ChevronRight class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{{ s.text }}</span>
            </span>
          </div>
        </div>
      </div>
    </template>

    <!-- Legacy flat-field rendering (backward compat) -->
    <template v-else>
      <!-- User Message -->
      <div
        v-if="msg.role === 'user'"
        class="flex flex-row-reverse max-w-[85%] items-end gap-2"
      >
        <div
          class="p-2 bg-blue-50 text-gray-800 rounded-2xl rounded-tr-none border border-blue-100 text-[15px] leading-relaxed break-words whitespace-pre-wrap"
        >
          <div v-if="msg.content">
            {{ msg.content }}
          </div>
          <div
            v-if="msg.images && msg.images.length > 0"
            class="flex flex-wrap gap-2 mt-2 justify-end"
          >
            <div
              v-for="(image, idx) in msg.images"
              :key="idx"
              class="relative group"
            >
              <img
                :src="image.url"
                :alt="image.name"
                class="w-32 h-32 object-cover rounded-lg border border-blue-200 cursor-pointer hover:opacity-90 transition"
                @click="$emit('preview-image', image)"
              />
            </div>
          </div>
          <div
            v-if="msg.files && msg.files.length > 0"
            class="flex flex-wrap gap-x-3 gap-y-1 mt-1"
          >
            <span
              v-for="(file, idx) in msg.files"
              :key="idx"
              class="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 cursor-pointer transition-colors text-sm"
              @click.stop="downloadFile(file)"
            >
              <FileText class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span class="hover:underline">{{ file.name }}</span>
            </span>
          </div>
        </div>
      </div>

      <!-- Assistant Message -->
      <div v-else class="flex max-w-[85%] items-start gap-3">
        <div
          v-if="showAvatar !== false"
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
          class="flex flex-col gap-1 min-w-0"
          :class="{ 'ml-11': showAvatar === false }"
        >
          <div :class="['agent-chat-bubble', assistantBubbleClass]">
            <div v-if="msg.content" class="overflow-hidden">
              <MarkdownViewer :content="msg.content" />
            </div>

            <div
              v-if="msg.images && msg.images.length > 0"
              class="grid grid-cols-2 gap-2 my-2"
            >
              <div
                v-for="(image, idx) in msg.images"
                :key="idx"
                class="relative group"
              >
                <img
                  :src="image.url"
                  :alt="image.name"
                  class="w-full h-32 object-cover rounded-lg border border-gray-200 cursor-pointer hover:opacity-90 transition"
                  @click="$emit('preview-image', image)"
                />
                <div
                  class="absolute top-1 right-1 bg-white/90 rounded px-2 py-0.5 text-[10px] text-gray-600 backdrop-blur-sm"
                >
                  {{ image.name }}
                </div>
              </div>
            </div>

            <div
              v-if="msg.files && msg.files.length > 0"
              class="flex flex-wrap gap-x-3 gap-y-1 my-1"
            >
              <span
                v-for="(file, idx) in msg.files"
                :key="idx"
                class="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer transition-colors text-sm"
                @click.stop="downloadFile(file)"
              >
                <FileText class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span class="hover:underline">{{ file.name }}</span>
              </span>
            </div>

            <PreviewButton
              v-if="msg.preview"
              :preview="msg.preview"
              :class="{
                'mt-2': msg.content || msg.images?.length || msg.files?.length,
              }"
              @click="$emit('preview-file', msg.preview)"
            />

            <MessageItemStage
              v-if="msg.stage && !msg.meta?.toolName"
              :stage="msg.stage"
              :meta="msg.meta"
              :fetch-logs="fetchLogs"
              :class="{
                'mt-3': msg.content || msg.images?.length || msg.files?.length,
              }"
            />

            <MessageItemTool
              v-if="msg.stage && msg.meta?.toolName"
              :stage="msg.stage"
              :meta="msg.meta"
              :fetch-logs="fetchLogs"
              :class="{
                'mt-3': msg.content || msg.images?.length || msg.files?.length,
              }"
            />

            <MessageItemWorkflow
              v-if="workflowVisible && msg.workflow"
              :workflow="msg.workflow"
              :has-asks="!!msg.asks?.length"
              :class="{
                'mt-3':
                  msg.content ||
                  msg.images?.length ||
                  msg.files?.length ||
                  msg.stage,
              }"
              @action-view="$emit('action-view', $event)"
            />

            <MessageItemReview
              v-if="reviewCard"
              :review="reviewCard"
              :class="{
                'mt-3':
                  msg.content ||
                  msg.images?.length ||
                  msg.files?.length ||
                  msg.stage ||
                  workflowVisible,
              }"
              @action-view="$emit('action-view', $event)"
            />

            <ViewActionButton
              v-if="msg.actionView && !reviewCard"
              :label="msg.actionView.label"
              :class="{
                'mt-1': msg.stage,
                'mt-2':
                  !msg.stage &&
                  (msg.content || msg.images?.length || msg.files?.length),
              }"
              @click="$emit('action-view', msg.actionView.data)"
            />

            <MessageItemAsk
              v-if="msg.asks && msg.asks.length > 0"
              :asks="msg.asks"
              @submit="handleQuestionnaireSubmit"
            />
          </div>

          <div
            v-if="msg.suggests && msg.suggests.length > 0"
            class="flex flex-col gap-1.5 mt-2"
          >
            <span
              v-for="(s, idx) in msg.suggests"
              :key="idx"
              class="inline-flex items-center gap-1.5 text-sm transition-colors w-fit"
              :class="
                s.checked
                  ? 'text-gray-400 dark:text-gray-500 pointer-events-none'
                  : 'text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer'
              "
              @click="!s.checked && handleSuggestClick(idx, s.text)"
            >
              <ChevronRight class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{{ s.text }}</span>
            </span>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import Bot from '~icons/lucide/bot'
import ChevronRight from '~icons/lucide/chevron-right'
import FileText from '~icons/lucide/file-text'
import { computed } from 'vue'
import DirBrowserButton from '../../DirBrowser/Button.vue'
import MarkdownViewer from '../../MarkdownViewer.vue'
import type {
  AgentMessage,
  FilePreview,
  MessageAsk,
  SuggestPart,
} from '../types'
import MessageItemAsk from './MessageItemAsk.vue'
import MessageItemReview from './MessageItemReview.vue'
import MessageItemStage from './MessageItemStage.vue'
import MessageItemTool from './MessageItemTool.vue'
import MessageItemWorkflow from './MessageItemWorkflow.vue'
import PreviewButton from './PreviewButton.vue'
import ViewActionButton from './ViewActionButton.vue'
import { isAgentChatHiddenMessage } from '../../../composables/agentChatMessage'

const props = defineProps<{
  msg: AgentMessage
  botAvatar?: string
  hideWorkflow?: boolean
  /** Whether to show the avatar for assistant messages (default true) */
  showAvatar?: boolean
  fetchLogs?: (toolCallId: string) => Promise<{
    items: any[]
    process?: any[]
    status?: string
    durationMs?: number
  }>
}>()

const emit = defineEmits<{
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

const { t } = useI18n()

// ─── Parts-based computed helpers ───────────────────────────────────────

/** Suggest parts extracted from parts array */
const suggestParts = computed<SuggestPart[]>(() => {
  if (!props.msg.parts) return []
  return props.msg.parts.filter((p): p is SuggestPart => p.type === 'suggest')
})

/** Check if there is a text part before the given index */
function hasTextBefore(idx: number): boolean {
  if (!props.msg.parts) return false
  for (let i = 0; i < idx; i++) {
    if (props.msg.parts[i].type === 'text') return true
  }
  return false
}

/** Check if there is a non-text visible part before the given index */
function hasNonTextBefore(idx: number): boolean {
  if (!props.msg.parts) return false
  for (let i = 0; i < idx; i++) {
    const p = props.msg.parts[i]
    if (p.type !== 'text' && p.type !== 'suggest') return true
  }
  return false
}

// ─── Legacy computed helpers ────────────────────────────────────────────

const workflowVisible = computed(
  () => !!props.msg.workflow && !props.hideWorkflow
)

const reviewCard = computed(() => {
  if (props.msg.review) return props.msg.review
  const data = props.msg.actionView?.data
  const auditId = Number(data?.auditId ?? 0)
  if (!auditId) return null
  return {
    id: auditId,
    type: (data?.reviewType ?? 'code') as 'code',
    title: props.msg.actionView?.label ?? t('agentChat.reviewOpen'),
    summary: data?.summary ?? '',
    status: (data?.status ?? 'pending') as 'pending',
    diffStat: data?.diffStat ?? '',
  }
})

const hasStructuredOnlyContent = computed(() => {
  // Parts-based check
  if (props.msg.parts && props.msg.parts.length > 0) {
    const nonSuggest = props.msg.parts.filter((p) => p.type !== 'suggest')
    if (nonSuggest.length === 0) return false
    const hasPlain = nonSuggest.some(
      (p) =>
        p.type === 'text' ||
        p.type === 'image' ||
        p.type === 'file' ||
        p.type === 'preview'
    )
    return !hasPlain
  }
  // Legacy check
  return (
    workflowVisible.value &&
    !props.msg.content &&
    !props.msg.images?.length &&
    !props.msg.files?.length &&
    !props.msg.preview &&
    !props.msg.stage &&
    !reviewCard.value &&
    !props.msg.actionView
  )
})

const isHiddenWorkflowOnly = computed(() => {
  // Parts-based check
  if (props.msg.parts && props.msg.parts.length > 0) {
    if (props.hideWorkflow) {
      const nonWorkflowParts = props.msg.parts.filter(
        (p) => p.type !== 'workflow' && p.type !== 'suggest'
      )
      return nonWorkflowParts.length === 0
    }
    return false
  }
  // Legacy check
  return (
    !!props.msg.workflow &&
    props.hideWorkflow &&
    !props.msg.content &&
    !props.msg.images?.length &&
    !props.msg.files?.length &&
    !props.msg.preview &&
    !props.msg.stage &&
    !reviewCard.value &&
    !props.msg.actionView &&
    !props.msg.asks?.length &&
    !props.msg.suggests?.length
  )
})

const isHiddenMessage = computed(() => {
  return isHiddenWorkflowOnly.value || isAgentChatHiddenMessage(props.msg)
})

const assistantBubbleClass = computed(() => {
  const base =
    'text-gray-800 dark:text-gray-200 text-[15px] leading-relaxed break-words'
  if (hasStructuredOnlyContent.value) return base
  return `${base} py-2 px-3 bg-white dark:bg-gray-800 rounded-2xl rounded-tl-none border border-gray-100 dark:border-gray-700`
})

const handleQuestionnaireSubmit = (asks: MessageAsk[]) => {
  emit('questionnaire-submit', { msgId: props.msg.id, asks })
}

const handleSuggestClick = (index: number, text: string) => {
  emit('suggest-click', { msgId: props.msg.id, text, index })
}

const downloadFile = (file: { name: string; url?: string; file?: File }) => {
  let url: string
  let needRevoke = false
  if (file.url) {
    url = file.url
  } else if (file.file) {
    url = URL.createObjectURL(file.file)
    needRevoke = true
  } else {
    return
  }
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  if (needRevoke) {
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
}
</script>
