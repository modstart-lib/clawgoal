<template>
  <a-modal
    :keyboard="false"
    :mask-closable="false"
    :open="open"
    :title="
      editingItem
        ? t('claw.project.noteEditTitle')
        : t('claw.project.noteAddTitle')
    "
    :footer="null"
    width="var(--modal-width-large)"
    :body-style="{ minHeight: 'var(--modal-height-large)' }"
    @cancel="handleCancel"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-4 py-2">
      <!-- 内容 -->
      <div>
        <div
          class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
        >
          {{ t('claw.project.noteContentLabel') }}
          <span class="text-red-500">*</span>
        </div>
        <MarkdownEditor
          v-model="form.content"
          :placeholder="t('claw.project.noteContentPlaceholder')"
        />
      </div>

      <!-- 标题 -->
      <div>
        <div
          class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
        >
          {{ t('claw.project.noteTitleLabel') }}
        </div>
        <div class="flex items-center gap-2">
          <a-input
            v-model:value="form.title"
            :placeholder="
              autoGen.generatingTitle.value
                ? t('claw.project.titlePlaceholderGenerating')
                : t('claw.project.noteTitlePlaceholder')
            "
            :maxlength="200"
            class="flex-1"
            @focus="autoGen.handleTitleFocus"
          />
          <AiRegenerateButton
            :loading="autoGen.generatingTitle.value"
            @click="autoGen.regenerateTitle()"
          />
        </div>
      </div>

      <!-- 类型 -->
      <div>
        <div
          class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
        >
          {{ t('claw.project.noteTypeLabel') }}
        </div>
        <a-auto-complete
          v-model:value="form.type"
          :options="typeOptions"
          :placeholder="t('claw.project.noteTypePlaceholder')"
          :filter-option="filterTypeOption"
          class="w-full"
          allow-clear
        />
      </div>

      <!-- Meta (JSON) -->
      <div>
        <div
          class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
        >
          {{ t('claw.event.metaTitle') }}
        </div>
        <MetaEditor v-model="form.meta" />
      </div>

      <div class="flex justify-end gap-2 pt-2">
        <a-button @click="handleCancel">{{
          t('claw.project.cancel')
        }}</a-button>
        <a-button type="primary" :loading="saving" @click="handleSave">
          {{
            autoGen.generatingTitle.value
              ? t('claw.project.generatingTitle')
              : t('claw.project.save')
          }}
        </a-button>
      </div>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import {
  addNote,
  editNote,
  generateNoteTitle,
  type Note,
} from '@/claw/api/note'
import MarkdownEditor from '@/components/MarkdownEditor.vue'
import MetaEditor from '@/components/MetaEditor.vue'
import { message } from 'ant-design-vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { testActionSet, testActionUnset } from '@/utils/test'
import { useAutoGenerate } from '@/composables/useAutoGenerate'
import AiRegenerateButton from '@/components/AiRegenerateButton.vue'

const { t } = useI18n()

const props = defineProps<{
  open: boolean
  projectId: number
  editingItem: Note | null
  projectTypes?: string[]
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'refresh'): void
}>()

const saving = ref(false)
const form = ref({
  title: '',
  type: undefined as string | undefined,
  content: '',
  meta: null as Record<string, unknown> | null,
})

const autoGen = useAutoGenerate({
  sourceField: () => form.value.content,
  titleField: () => form.value.title,
  setTitle: (v: string) => {
    form.value.title = v
  },
  generateTitle: async (content: string) => {
    const title = await generateNoteTitle(content)
    return title || ''
  },
})

const typeOptions = computed(() =>
  (props.projectTypes ?? []).map((t) => ({ value: t }))
)

const filterTypeOption = (input: string, option: { value: string }) =>
  option.value.toLowerCase().includes(input.toLowerCase())

watch(
  () => props.editingItem,
  (item) => {
    if (item) {
      form.value = {
        title: item.title,
        type: item.type || undefined,
        content: item.content || '',
        meta: item.meta ?? null,
      }
    } else {
      form.value = { title: '', type: undefined, content: '', meta: null }
    }
  },
  { immediate: true }
)

watch(
  () => props.open,
  (val) => {
    if (!val) {
      form.value = { title: '', type: undefined, content: '', meta: null }
    }
  }
)

onMounted(() => {
  testActionSet('modal.fillTitle', (val: string) => {
    form.value.title = val
  })
  testActionSet('claw.note.modal.fillTitle', (val: string) => {
    form.value.title = val
  })
  testActionSet('modal.submit', () => handleSave())
  testActionSet('claw.note.modal.submit', () => handleSave())
  testActionSet('modal.fillContent', (val: string) => {
    form.value.content = val
  })
  testActionSet('claw.note.modal.fillContent', (val: string) => {
    form.value.content = val
  })
  testActionSet('modal.close', () => emit('update:open', false))
  testActionSet('claw.note.modal.close', () => emit('update:open', false))
})
onUnmounted(() => {
  testActionUnset('modal.fillTitle')
  testActionUnset('claw.note.modal.fillTitle')
  testActionUnset('modal.fillContent')
  testActionUnset('claw.note.modal.fillContent')
  testActionUnset('modal.submit')
  testActionUnset('claw.note.modal.submit')
  testActionUnset('modal.close')
  testActionUnset('claw.note.modal.close')
})

const handleCancel = () => {
  emit('update:open', false)
}

const handleSave = async () => {
  if (!form.value.content.trim()) {
    message.warning(t('claw.project.noteContentRequired'))
    return
  }
  await autoGen.generateBeforeSubmit()
  saving.value = true
  try {
    if (props.editingItem) {
      await editNote(props.editingItem.id, {
        title: form.value.title,
        type: form.value.type || undefined,
        content: form.value.content || undefined,
        meta: form.value.meta ?? undefined,
      })
      message.success(t('claw.project.noteUpdated'))
    } else {
      await addNote({
        projectId: props.projectId,
        title: form.value.title,
        type: form.value.type || undefined,
        content: form.value.content || undefined,
        meta: form.value.meta ?? undefined,
      })
      message.success(t('claw.project.noteAdded'))
    }
    emit('update:open', false)
    emit('refresh')
  } catch {
    message.error(t('claw.project.noteSaveFailed'))
  } finally {
    saving.value = false
  }
}
</script>
