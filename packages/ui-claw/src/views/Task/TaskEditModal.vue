<script setup lang="ts">
import { editTask, generateTaskTitle } from '@/claw/api/task'
import { useAgentStore } from '@/claw/stores/agent'
import MarkdownEditor from '@/components/MarkdownEditor.vue'
import AgentSelector from '@/claw/views/Agent/AgentSelector.vue'
import TaskSelector from '@/claw/views/Task/TaskSelector.vue'
import { message } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { testActionSet, testActionUnset } from '@/utils/test'

interface TaskItem {
  id: number
  title: string
  description?: string
  agentId?: number | null
  projectId?: number | null
  dueAt?: string
  estimatedHours?: number | null
  parentId?: number
  needs?: string[]
}

const { t } = useI18n()

const props = defineProps<{ open: boolean; task: TaskItem | null }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; updated: [] }>()

const generatingTitle = ref(false)

/** Auto-generate title from description when title is empty and title input receives focus */
const handleTitleFocus = async () => {
  if (form.value.title.trim() || !form.value.description.trim()) return
  if (generatingTitle.value) return
  generatingTitle.value = true
  try {
    const title = await generateTaskTitle(form.value.description)
    if (title && !form.value.title.trim()) {
      form.value.title = title
    }
  } catch {
    // silent fail — user can type title manually
  } finally {
    generatingTitle.value = false
  }
}

const submitting = ref(false)
const form = ref({
  title: '',
  description: '',
  agentId: undefined as string | undefined,
  dueAt: null as string | null,
  estimatedHours: null as number | null,
  needs: [] as string[],
})

watch(
  () => props.open,
  async (val) => {
    if (val && props.task) {
      useAgentStore().load()
      form.value = {
        title: props.task.title,
        description: props.task.description ?? '',
        agentId: props.task.agentId ? String(props.task.agentId) : undefined,
        dueAt: props.task.dueAt || null,
        estimatedHours: props.task.estimatedHours ?? null,
        needs: props.task.needs ?? [],
      }
    }
  }
)

const handleOk = async () => {
  if (!form.value.title.trim()) {
    message.warning(t('claw.task.titleRequired'))
    return
  }
  if (!props.task) return
  submitting.value = true
  try {
    await editTask({
      id: props.task.id,
      title: form.value.title.trim(),
      description: form.value.description.trim() || null,
      agentId:
        form.value.agentId === '0'
          ? null
          : form.value.agentId
            ? Number(form.value.agentId)
            : null,
      dueAt: form.value.dueAt || null,
      estimatedHours: form.value.estimatedHours ?? null,
      needs: form.value.needs,
    })
    message.success(t('claw.task.editSuccess'))
    emit('update:open', false)
    emit('updated')
  } catch (e: any) {
    message.error(e.message || t('claw.task.editFailed'))
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  testActionSet('modal.fillTitle', (title: string) => {
    form.value.title = title
  })
  testActionSet('modal.submit', () => handleOk())
  testActionSet('modal.close', () => emit('update:open', false))
})

onUnmounted(() => {
  testActionUnset('modal.fillTitle')
  testActionUnset('modal.submit')
  testActionUnset('modal.close')
})
</script>

<template>
  <a-modal
    width="var(--modal-width-default)"
    :keyboard="false"
    :mask-closable="false"
    :open="open"
    :title="t('claw.task.editTitle')"
    :confirm-loading="submitting"
    :ok-text="t('common.save')"
    :cancel-text="t('common.cancel')"
    @ok="handleOk"
    @cancel="emit('update:open', false)"
  >
    <a-form layout="vertical" class="mt-4">
      <a-form-item :label="t('claw.task.descLabel')">
        <MarkdownEditor
          v-model="form.description"
          :placeholder="t('claw.task.addDescPlaceholder')"
        />
      </a-form-item>

      <a-form-item :label="t('claw.task.titleLabel')" required>
        <a-input
          v-model:value="form.title"
          :placeholder="t('claw.task.addTitlePlaceholder')"
          :maxlength="200"
          :disabled="generatingTitle"
          @focus="handleTitleFocus"
        />
      </a-form-item>

      <a-form-item :label="t('claw.task.agentLabel')">
        <AgentSelector
          v-model:value="form.agentId"
          :empty-label="t('claw.task.manualExecution')"
          :allow-clear="true"
          :project-id="task?.projectId ?? undefined"
        />
      </a-form-item>
      <div class="grid grid-cols-2 gap-3">
        <a-form-item :label="t('claw.task.dueDateLabel')">
          <a-date-picker
            v-model:value="form.dueAt"
            class="!w-full"
            :placeholder="t('claw.task.dueDatePlaceholder')"
            value-format="YYYY-MM-DD"
          />
        </a-form-item>
        <a-form-item :label="t('claw.task.estimatedHoursLabel')">
          <a-input-number
            v-model:value="form.estimatedHours"
            class="!w-full"
            :min="0.5"
            :step="0.5"
            :placeholder="t('claw.task.estimatedHoursPlaceholder')"
          />
        </a-form-item>
      </div>
      <a-form-item
        v-if="task?.parentId"
        :label="t('claw.task.prerequisitesLabel')"
      >
        <TaskSelector
          v-model="form.needs"
          :parent-id="task.parentId"
          :exclude-id="task?.id"
        />
      </a-form-item>
    </a-form>
  </a-modal>
</template>
