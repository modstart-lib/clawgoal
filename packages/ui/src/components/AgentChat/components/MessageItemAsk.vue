<template>
  <div
    class="shadow-sm rounded-lg bg-gray-50 mt-2 dark:bg-gray-800 overflow-hidden"
  >
    <div v-if="isCompleted" class="p-4">
      <div
        class="flex items-center gap-2 text-gray-600 dark:text-gray-400 mb-4"
      >
        <Check class="w-4 h-4" />
        <span class="text-sm font-medium">{{
          $t('agentChat.answeredN', { count: localAsks.length })
        }}</span>
      </div>
      <div class="space-y-3">
        <div v-for="(ask, index) in localAsks" :key="index" class="text-sm">
          <div class="text-base text-gray-700 dark:text-gray-300 mb-1">
            <MarkdownViewer :content="ask.question" />
          </div>
          <div
            class="text-gray-600 dark:text-gray-400 pl-3 border-l-2 border-blue-400"
          >
            {{ ask.optionSelected }}
          </div>
        </div>
      </div>
    </div>

    <div v-else class="p-4">
      <div class="mb-4">
        <div class="text-base text-gray-800 dark:text-gray-200">
          <MarkdownViewer :content="currentAsk.question" />
        </div>
        <div class="space-y-2">
          <div
            v-for="(option, index) in currentAsk.options"
            :key="index"
            data-testid="agent-chat-ask-option"
            class="w-full flex items-start gap-3 p-2 rounded-lg border transition-all text-left cursor-pointer"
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
            <div class="flex-1 text-sm text-gray-700 dark:text-gray-300">
              {{ option }}
            </div>
            <Check
              v-if="currentAsk.optionActive === index + 1"
              class="w-5 h-5 text-blue-500 shrink-0"
            />
            <div v-else class="w-5 h-5 shrink-0"></div>
          </div>

          <div
            class="w-full flex items-start gap-3 p-2 rounded-lg border transition-all cursor-text"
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
              :placeholder="$t('agentChat.otherOption')"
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
      <div class="mt-4 pt-4 border-t border-gray-200">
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
  </div>
</template>

<script setup lang="ts">
import MarkdownViewer from '@/components/MarkdownViewer.vue'
import { Button as AButton, Textarea as ATextarea } from 'ant-design-vue'
import Check from '~icons/lucide/check'
import ChevronLeft from '~icons/lucide/chevron-left'
import ChevronRight from '~icons/lucide/chevron-right'
import Edit3 from '~icons/lucide/edit-3'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { MessageAsk } from '../types'

const props = defineProps<{
  asks: MessageAsk[]
}>()

const emit = defineEmits<{
  (e: 'submit', asks: MessageAsk[]): void
}>()

const currentIndex = ref(0)

type LocalMessageAsk = Omit<MessageAsk, 'options'> & { options: string[] }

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
      options: (ask.options ?? []).map((option: any) =>
        typeof option === 'string' ? option : (option?.label ?? '')
      ),
      optionActive:
        ask.optionActive ??
        (ask.optionSelected || (ask as any).answered ? 0 : -1),
      optionSelected: ask.optionSelected ?? (ask as any).answered,
    }))
  },
  { immediate: true, deep: true }
)

const currentAsk = computed(() => localAsks.value[currentIndex.value])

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
  if (currentAsk.value.optionActive === -1 || !currentAsk.value.optionActive) {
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
    } else if (ask.optionActive > 0) {
      ask.optionSelected = ask.options[ask.optionActive - 1]
    }
  })

  emit('submit', localAsks.value)
}
</script>
