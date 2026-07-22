<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import MarkdownEditor from '@/components/MarkdownEditor.vue'
import { testActionSet, testActionUnset } from '@/utils/test'
import FileText from '~icons/lucide/file-text'
import Pencil from '~icons/lucide/pencil'
import RefreshCw from '~icons/lucide/refresh-cw'

// ── Types ─────────────────────────────────────────────────────────────────────

export interface PlaceholderVar {
  label: string
  description: string
}

// ── Props ─────────────────────────────────────────────────────────────────────

const props = withDefaults(
  defineProps<{
    /** Unique key for test action prefix (e.g. 'system', 'backlogPrompt') */
    itemKey: string
    /** Card title shown above the prompt summary */
    title: string
    /** Short description below the title */
    description?: string
    /** Current prompt value (v-model) */
    modelValue: string
    /** Default prompt used when value is empty */
    defaultPrompt?: string
    /** Placeholder variables that can be inserted into the editor */
    placeholderVars?: PlaceholderVar[]
    /** Structured user input fields sent separately from the system prompt */
    userInputFields?: string[]
    /** Whether the panel is in a loading state */
    loading?: boolean
    /** Callback when saving the prompt. If not provided, modelValue is updated directly */
    onSave?: (value: string) => Promise<void>
    /** Callback when the refresh button is clicked */
    onRefresh?: () => void
    /** Number of rows for the Markdown editor (default 16) */
    editorRows?: number
    /** Placeholder text for the editor */
    editorPlaceholder?: string
  }>(),
  {
    description: '',
    defaultPrompt: '',
    placeholderVars: () => [],
    userInputFields: () => [],
    loading: false,
    onSave: undefined,
    onRefresh: undefined,
    editorRows: 16,
    editorPlaceholder: '',
  }
)

const { t } = useI18n()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

// ── State ────────────────────────────────────────────────────────────────────

const modalOpen = ref(false)
const editValue = ref('')
const localSaving = ref(false)

const displayValue = computed(() => props.modelValue || props.defaultPrompt)
const isSaving = computed(() => localSaving.value)

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Get a short summary of the prompt for display in the card.
 * Shows first 2-3 lines up to ~150 characters.
 */
function getPromptSummary(prompt: string): string {
  if (!prompt) return t('modelPromptEditor.notConfigured')
  const lines = prompt.split('\n').filter(Boolean)
  const summary = lines.slice(0, 3).join('\n')
  if (summary.length > 150) {
    return summary.slice(0, 150) + '…'
  }
  if (lines.length > 3) {
    return summary + '\n…'
  }
  return summary
}

// ── Modal handlers ──────────────────────────────────────────────────────────

function handleOpenEdit() {
  editValue.value = displayValue.value
  modalOpen.value = true
}

async function handleSave() {
  if (!props.onSave) {
    emit('update:modelValue', editValue.value)
    modalOpen.value = false
    return
  }
  localSaving.value = true
  try {
    await props.onSave(editValue.value)
    emit('update:modelValue', editValue.value)
    modalOpen.value = false
  } catch {
    // Modal stays open on error; parent is responsible for error messaging
  } finally {
    localSaving.value = false
  }
}

function handleCancel() {
  modalOpen.value = false
}

function handlePlaceholderClick(label: string) {
  editValue.value += label
}

function handleReset() {
  editValue.value = props.defaultPrompt || ''
}

// ── Test actions ────────────────────────────────────────────────────────────

const actionName = (name: string) => `${props.itemKey}.${name}`

onMounted(() => {
  testActionSet(actionName('edit.show'), () => {
    editValue.value = displayValue.value
    modalOpen.value = true
  })
  testActionSet(actionName('edit.fill'), (data: unknown) => {
    const d = data as { value?: string }
    if (d.value !== undefined) editValue.value = d.value
  })
  testActionSet(actionName('edit.submit'), async () => {
    await handleSave()
  })
  testActionSet(actionName('edit.isSubmitSuccess'), () => !isSaving.value)
  testActionSet(actionName('edit.close'), () => {
    modalOpen.value = false
  })
  testActionSet(actionName('edit.reset'), () => handleReset())
})

onUnmounted(() => {
  testActionUnset(actionName('edit.show'))
  testActionUnset(actionName('edit.fill'))
  testActionUnset(actionName('edit.submit'))
  testActionUnset(actionName('edit.isSubmitSuccess'))
  testActionUnset(actionName('edit.close'))
  testActionUnset(actionName('edit.reset'))
})
</script>

<template>
  <!-- ── Horizontal Prompt Card ──────────────────────────────────────────── -->
  <div
    class="rounded-xl border border-gray-100/80 dark:border-gray-700/50 bg-gradient-to-br from-gray-50 to-gray-100/80 dark:from-gray-800/40 dark:to-gray-900/50 p-3 flex justify-between items-start gap-2"
  >
    <!-- Left: title + description + summary -->
    <div class="flex-1 min-w-0">
      <div class="flex items-center gap-1.5 mb-1">
        <FileText
          class="w-3.5 h-3.5 text-primary shrink-0"
          aria-hidden="true"
        />
        <span class="font-medium text-[13px]">{{ title }}</span>
      </div>
      <p
        v-if="description"
        class="text-xs text-gray-500 dark:text-gray-400 mb-1"
      >
        {{ description }}
      </p>
      <p
        class="text-xs text-gray-500 dark:text-gray-400 leading-relaxed whitespace-pre-wrap overflow-hidden text-ellipsis line-clamp-3"
      >
        {{ getPromptSummary(displayValue) }}
      </p>
    </div>

    <!-- Right: action buttons -->
    <div class="flex flex-col gap-1 shrink-0">
      <a-tooltip :title="t('modelPromptEditor.editTooltip')">
        <a-button type="primary" ghost @click="handleOpenEdit">
          <div class="inline-flex items-center gap-1">
            <Pencil class="w-3 h-3" aria-hidden="true" />
            {{ t('modelPromptEditor.edit') }}
          </div>
        </a-button>
      </a-tooltip>
      <a-tooltip v-if="onRefresh" :title="t('common.refresh')">
        <a-button @click="onRefresh">
          <RefreshCw class="w-3 h-3" aria-hidden="true" />
        </a-button>
      </a-tooltip>
    </div>
  </div>

  <!-- ── Edit Modal ──────────────────────────────────────────────────────── -->
  <a-modal
    :open="modalOpen"
    :title="t('modelPromptEditor.editTitle', { title })"
    width="var(--modal-width-default)"
    :body-style="{ minHeight: '300px' }"
    :confirm-loading="isSaving"
    :keyboard="false"
    :mask-closable="false"
    destroy-on-close
    @ok="handleSave"
    @cancel="handleCancel"
  >
    <MarkdownEditor
      v-model="editValue"
      :placeholder="
        editorPlaceholder || t('modelPromptEditor.editorPlaceholder')
      "
      :preview="false"
      class="min-h-[200px]"
    />

    <!-- Placeholder variables -->
    <div v-if="placeholderVars.length > 0" class="mt-3">
      <p class="text-sm text-gray-500 dark:text-gray-400 mb-2">
        {{ t('modelPromptEditor.placeholderVarsHint') }}
      </p>
      <div class="flex flex-wrap gap-2">
        <a-tooltip
          v-for="v in placeholderVars"
          :key="v.label"
          :title="v.description"
        >
          <a-button size="small" @click="handlePlaceholderClick(v.label)">
            <div class="inline-flex items-center gap-1">
              <FileText class="w-3.5 h-3.5" aria-hidden="true" />
              {{ v.label }}
            </div>
          </a-button>
        </a-tooltip>
      </div>
    </div>

    <!-- User input fields info -->
    <div v-if="userInputFields.length > 0" class="mt-3">
      <p class="text-sm text-gray-500 dark:text-gray-400 mb-1.5">
        {{ t('modelPromptEditor.userInputFieldsHint') }}
      </p>
      <div class="flex flex-wrap gap-2">
        <span
          v-for="field in userInputFields"
          :key="field"
          class="inline-flex items-center px-2 py-0.5 text-xs font-mono rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300"
        >
          {{ field }}
        </span>
      </div>
    </div>

    <!-- Footer buttons -->
    <template #footer>
      <div class="flex justify-end gap-2">
        <a-button v-if="defaultPrompt" @click="handleReset">
          {{ t('modelPromptEditor.resetDefault') }}
        </a-button>
        <a-button type="primary" :loading="isSaving" @click="handleSave">
          {{ t('modelPromptEditor.save') }}
        </a-button>
      </div>
    </template>
  </a-modal>
</template>
