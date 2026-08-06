<template>
  <!-- 已完成状态：轻量行内样式，类似工具调用 -->
  <div
    v-if="isCompleted"
    class="space-y-0.5 min-w-0 overflow-hidden"
    data-testid="agent-chat-ask-card"
  >
    <div
      v-for="(ask, index) in localAsks"
      :key="index"
      class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-sm text-slate-500 dark:text-slate-400 py-0.5 min-w-0"
    >
      <MessageCircleQuestion
        class="w-3.5 h-3.5 text-slate-400 shrink-0 self-center"
        aria-hidden="true"
      />
      <span class="break-words min-w-0">{{ ask.question }}</span>
      <span
        class="text-emerald-600 dark:text-emerald-400 font-medium break-words min-w-0"
        >→ {{ ask.optionSelected }}</span
      >
    </div>
  </div>

  <!-- 未完成状态：圆角卡片 -->
  <div
    v-else
    class="mb-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm p-3"
    data-testid="agent-chat-ask-card"
  >
    <div class="mb-3">
      <div class="text-sm text-gray-800 dark:text-gray-200">
        <MarkdownViewer :content="currentAsk.question" />
      </div>
      <div class="space-y-2">
        <div
          v-for="(option, index) in currentOptions"
          :key="index"
          data-testid="agent-chat-ask-option"
          class="w-full flex items-start gap-2 p-1.5 rounded border transition-all text-left cursor-pointer"
          :class="
            currentAsk.optionActive === index + 1
              ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30'
              : 'border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 hover:border-gray-300'
          "
          @click="handleOptionClick(index + 1)"
        >
          <div
            class="shrink-0 w-5 h-5 rounded-full border flex items-center justify-center text-xs font-medium"
            :class="
              currentAsk.optionActive === index + 1
                ? 'border-blue-500 bg-blue-500 text-white'
                : 'border-gray-300 dark:border-gray-500 text-gray-500 dark:text-gray-400'
            "
          >
            {{ index + 1 }}
          </div>
          <div class="flex-1 text-xs text-gray-700 dark:text-gray-300">
            {{ getOptionLabel(option) }}
          </div>
          <Check
            v-if="currentAsk.optionActive === index + 1"
            class="w-5 h-5 text-blue-500 shrink-0"
          />
          <div v-else class="w-5 h-5 shrink-0"></div>
        </div>

        <div
          class="w-full flex items-start gap-2 p-1.5 rounded border transition-all cursor-text"
          :class="
            currentAsk.optionActive === -1
              ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/30'
              : 'border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700'
          "
          @click="focusCustomTextarea"
        >
          <div
            class="shrink-0 w-5 h-5 rounded-full border flex items-center justify-center text-xs font-medium"
            :class="
              currentAsk.optionActive === -1
                ? 'border-blue-500 bg-blue-500 text-white'
                : 'border-gray-300 text-gray-500'
            "
          >
            <Edit3 class="w-3 h-3" />
          </div>
          <a-textarea
            ref="textareaRef"
            v-model:value="currentAsk.optionInput"
            :placeholder="customInputPlaceholder"
            class="flex-1"
            :auto-size="{ minRows: 1, maxRows: 6 }"
            @input="handleCustomInput"
            @focus="handleCustomInputFocus"
          />
          <Check
            v-if="currentAsk.optionActive === -1"
            class="w-5 h-5 text-blue-500 shrink-0"
          />
        </div>
      </div>
    </div>

    <!-- 底部导航和提交 -->
    <div class="mt-3 pt-3 border-t border-gray-200">
      <!-- 题目导航 -->
      <div class="flex justify-between items-center mb-3">
        <div class="text-sm text-gray-500">
          {{ currentIndex + 1 }}/{{ localAsks.length }}
        </div>
        <div class="flex gap-2">
          <a-button
            type="default"
            class="inline-flex items-center"
            :disabled="currentIndex === 0"
            @click="prevQuestion"
          >
            <ChevronLeft class="w-4 h-4" aria-hidden="true" />
          </a-button>
          <a-button
            type="default"
            class="inline-flex items-center"
            :disabled="currentIndex === localAsks.length - 1"
            @click="nextQuestion"
          >
            <ChevronRight class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </div>
      </div>

      <!-- 提交按钮 -->
      <a-button
        type="primary"
        block
        :disabled="isSubmitting || !canSubmit"
        :loading="isSubmitting"
        @click="submitAnswers"
      >
        {{
          isSubmitting
            ? $t('agentChat.submitting')
            : $t('agentChat.submitAnswer')
        }}
      </a-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import MarkdownViewer from '@/components/MarkdownViewer.vue'
import { Button as AButton, Textarea as ATextarea } from 'ant-design-vue'
import Check from '~icons/lucide/check'
import ChevronLeft from '~icons/lucide/chevron-left'
import ChevronRight from '~icons/lucide/chevron-right'
import Edit3 from '~icons/lucide/edit-3'
import MessageCircleQuestion from '~icons/lucide/message-circle-question'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { MessageAsk } from '../types'

const props = defineProps<{
  asks: MessageAsk[]
}>()

const emit = defineEmits<{
  (e: 'submit', asks: MessageAsk[]): void
}>()

const currentIndex = ref(0)
const { t } = useI18n()

type LocalMessageAsk = MessageAsk

const localAsks = ref<LocalMessageAsk[]>([])

const isSubmitting = ref(false)

const textareaRef = ref<any>(null)

onMounted(() => {
  // Auto-focus textarea if custom input is the default option
  nextTick(() => tryFocusTextarea())
})

watch(
  () => props.asks,
  (newAsks) => {
    localAsks.value = newAsks.map((ask) => ({
      ...ask,
      options: ask.options ?? [],
      optionActive:
        ask.optionActive ??
        (ask.optionSelected || (ask as any).answered ? 0 : 0),
      optionSelected: ask.optionSelected ?? (ask as any).answered,
    }))
  },
  { immediate: true, deep: true }
)

const currentAsk = computed(() => localAsks.value[currentIndex.value])
const currentOptions = computed(() => getVisibleOptions(currentAsk.value))
const customInputPlaceholder = computed(() =>
  currentAsk.value && isAuditDecisionAsk(currentAsk.value)
    ? t('agentChat.continueModify')
    : t('agentChat.otherOption')
)

const isCompleted = computed(() => {
  return localAsks.value.every((ask) => ask.optionSelected)
})

const canSubmit = computed(() => {
  return localAsks.value.every(
    (ask) =>
      ask.optionSelected ||
      ask.optionActive > 0 ||
      (ask.optionActive === -1 && ask.optionInput?.trim())
  )
})

const selectOption = (optionIndex: number) => {
  currentAsk.value.optionActive = optionIndex
}

const getOptionLabel = (option: string | { label: string; value: string }) =>
  typeof option === 'string' ? option : option.label

const getOptionValue = (option: string | { label: string; value: string }) =>
  typeof option === 'string' ? option : option.value

const isAuditDecisionAsk = (ask: MessageAsk) => {
  const options = Array.isArray(ask.options) ? ask.options : []
  return options.some((option) => {
    if (typeof option === 'string') {
      return (
        option === 'approved' || option === 'rejected' || option === 'cancelled'
      )
    }
    const value = String(option.value ?? '')
    return value === 'approved' || value === 'rejected' || value === 'cancelled'
  })
}

const getVisibleOptions = (ask: MessageAsk) => {
  const options = Array.isArray(ask.options) ? ask.options : []
  if (!isAuditDecisionAsk(ask)) return options
  return options.filter((option) => getOptionValue(option) !== 'rejected')
}

const handleOptionClick = (optionIndex: number) => {
  selectOption(optionIndex)
}

const handleCustomInput = () => {
  if (currentAsk.value.optionInput && currentAsk.value.optionInput.trim()) {
    currentAsk.value.optionActive = -1
  }
}

const handleCustomInputFocus = () => {
  // Always switch to custom input mode when textarea is focused
  currentAsk.value.optionActive = -1
}

const focusCustomTextarea = () => {
  currentAsk.value.optionActive = -1
  nextTick(() => {
    textareaRef.value?.focus()
  })
}

const prevQuestion = () => {
  if (currentIndex.value > 0) {
    currentIndex.value--
    nextTick(() => tryFocusTextarea())
  }
}

const nextQuestion = () => {
  if (currentIndex.value < localAsks.value.length - 1) {
    currentIndex.value++
    nextTick(() => tryFocusTextarea())
  }
}

/** Auto-focus the textarea when the current question has no predefined option selected */
function tryFocusTextarea() {
  if (currentAsk.value.optionActive === -1) {
    textareaRef.value?.focus()
  }
}

const submitAnswers = () => {
  if (isSubmitting.value) {
    return
  }

  isSubmitting.value = true

  localAsks.value.forEach((ask) => {
    if (ask.optionActive === -1) {
      ask.optionSelected = ask.optionInput || ''
      ;(ask as any).answerValue = isAuditDecisionAsk(ask)
        ? ['rejected', ask.optionInput || ''].filter(Boolean).join('\n')
        : ask.optionSelected
    } else if (ask.optionActive > 0) {
      const option = getVisibleOptions(ask)[ask.optionActive - 1]!
      ask.optionSelected = getOptionLabel(option)
      ;(ask as any).answerValue = getOptionValue(option)
    }
  })

  emit('submit', localAsks.value)
}
</script>
