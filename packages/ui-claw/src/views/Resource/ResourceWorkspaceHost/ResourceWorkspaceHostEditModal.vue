<template>
  <a-modal
    width="var(--modal-width-default)"
    :keyboard="false"
    :mask-closable="false"
    :open="open"
    :title="$t('claw.resource.editWorkspaceHostTitle')"
    :ok-text="$t('claw.resource.saveBtn')"
    :cancel-text="$t('claw.resource.cancelBtn')"
    :confirm-loading="saving"
    @ok="handleOk"
    @cancel="emit('update:open', false)"
  >
    <a-form layout="vertical" class="mt-4">
      <a-form-item
        :label="$t('claw.resource.workspaceHostTitleLabel')"
        required
      >
        <a-input
          v-model:value="form.title"
          :placeholder="$t('claw.resource.workspaceHostTitlePlaceholder')"
        />
      </a-form-item>
      <a-form-item :label="$t('claw.resource.iconLabel')">
        <IconImageSelector v-model="form.icon" />
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue'
import { onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import IconImageSelector from '../../../../../ui/src/components/IconImageSelector.vue'
import {
  updateWorkspaceHost,
  type IconConfig,
  type WorkspaceHostRow,
} from '@/claw/api/workspaceHost'
import { testActionSet, testActionUnset } from '@/utils/test'

const { t } = useI18n()

const props = defineProps<{
  open: boolean
  connector: WorkspaceHostRow | null
}>()
const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
  (e: 'updated', row: WorkspaceHostRow): void
}>()

const saving = ref(false)
const form = reactive({ title: '', icon: null as IconConfig | null })

watch(
  () => props.open,
  (val) => {
    if (val && props.connector) {
      form.title = props.connector.title
      form.icon = props.connector.icon ?? null
    }
  }
)

const handleOk = async () => {
  if (!form.title.trim()) {
    message.warning(t('claw.resource.titleRequired'))
    return
  }
  if (!props.connector) return
  saving.value = true
  try {
    const row = await updateWorkspaceHost({
      id: props.connector.id,
      title: form.title.trim(),
      icon: form.icon ?? undefined,
    })
    emit('updated', row)
    emit('update:open', false)
    message.success(t('claw.resource.workspaceHostUpdated'))
  } catch {
    message.error(t('claw.resource.editFailed'))
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  testActionSet('modal.fillTitle', (title: string) => {
    form.title = title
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
