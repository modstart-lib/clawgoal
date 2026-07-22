<script setup lang="ts">
import { editChatSession } from '@/claw/api/agentSession'
import type { ChatSession } from '@/claw/api/agentSession'
import { message } from 'ant-design-vue'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { testActionSet, testActionUnset } from '@/utils/test'

const { t } = useI18n()

const props = defineProps<{
  open: boolean
  session: ChatSession | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  updated: [session: ChatSession]
}>()

const submitting = ref(false)
const title = ref('')

watch(
  () => props.open,
  (val) => {
    if (val && props.session) {
      title.value = props.session.title || ''
    }
  }
)

onMounted(() => {
  testActionSet('modal.fillTitle', (val: string) => {
    title.value = val
  })
  testActionSet('modal.submit', () => handleOk())
  testActionSet('modal.close', () => emit('update:open', false))
})
onUnmounted(() => {
  testActionUnset('modal.fillTitle')
  testActionUnset('modal.submit')
  testActionUnset('modal.close')
})

const handleOk = async () => {
  if (!props.session) return
  const trimmed = title.value.trim()
  if (!trimmed) {
    message.warning(t('claw.agent.sessionEditTitleRequired'))
    return
  }
  if (trimmed === (props.session.title || '')) {
    emit('update:open', false)
    return
  }
  submitting.value = true
  try {
    await editChatSession(props.session.id, trimmed)
    message.success(t('common.editSuccess'))
    emit('updated', { ...props.session, title: trimmed })
    emit('update:open', false)
  } catch {
    message.error(t('common.editFailed'))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <a-modal
    :open="open"
    :title="$t('claw.agent.sessionEditTitle')"
    width="var(--modal-width-default)"
    :confirm-loading="submitting"
    :ok-text="$t('common.save')"
    :cancel-text="$t('common.cancel')"
    @ok="handleOk"
    @cancel="emit('update:open', false)"
  >
    <a-form layout="vertical" class="mt-4">
      <a-form-item :label="$t('claw.agent.sessionEditTitleLabel')" required>
        <a-input
          v-model:value="title"
          :placeholder="$t('claw.agent.sessionEditTitlePlaceholder')"
          :maxlength="200"
          @keydown.enter="handleOk"
        />
      </a-form-item>
    </a-form>
  </a-modal>
</template>
