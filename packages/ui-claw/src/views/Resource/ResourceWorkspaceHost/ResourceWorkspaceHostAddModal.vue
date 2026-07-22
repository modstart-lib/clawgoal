<template>
  <a-modal
    width="var(--modal-width-default)"
    :keyboard="false"
    :mask-closable="false"
    :open="open"
    :title="$t('claw.resource.addWorkspaceHostTitle')"
    :ok-text="$t('claw.resource.addBtn')"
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
  addWorkspaceHost,
  type IconConfig,
  type WorkspaceHostRow,
} from '@/claw/api/workspaceHost'
import { testActionSet, testActionUnset } from '@/utils/test'

const { t } = useI18n()

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
  (e: 'created', row: WorkspaceHostRow): void
}>()

const saving = ref(false)
const form = reactive({ title: '', icon: null as IconConfig | null })

watch(
  () => props.open,
  (val) => {
    if (val) {
      form.title = ''
      form.icon = null
    }
  }
)

const handleOk = async () => {
  if (!form.title.trim()) {
    message.warning(t('claw.resource.titleRequired'))
    return
  }
  saving.value = true
  try {
    const row = await addWorkspaceHost({
      title: form.title.trim(),
      icon: form.icon ?? undefined,
    })
    ;(window as any).__workspaceHostLastCreated = row
    emit('created', row)
    emit('update:open', false)
    message.success(t('claw.resource.workspaceHostAdded'))
    return row
  } catch {
    message.error(t('claw.resource.addFailed'))
    return undefined
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  testActionSet(
    'workspaceHost.add.fill',
    (data?: { name?: string; title?: string; token?: string } | string) => {
      const title = typeof data === 'string' ? data : data?.title
      form.title = title || `UITest Workspace Host ${Date.now()}`
    }
  )
  testActionSet('modal.fillTitle', (title: string) => {
    form.title = title
  })
  testActionSet('workspaceHost.add.submit', () => handleOk())
  testActionSet('modal.submit', () => handleOk())
  testActionSet('modal.close', () => emit('update:open', false))
})

onUnmounted(() => {
  testActionUnset('workspaceHost.add.fill')
  testActionUnset('workspaceHost.add.submit')
  testActionUnset('modal.fillTitle')
  testActionUnset('modal.submit')
  testActionUnset('modal.close')
})
</script>
