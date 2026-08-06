<template>
  <a-modal
    :open="open"
    :title="t('claw.compAuditViewModal.title')"
    width="var(--modal-width-large)"
    :body-style="{
      padding: 0,
      height: 'calc(90vh - 110px)',
      display: 'flex',
      flexDirection: 'column',
    }"
    :footer="null"
    @cancel="$emit('close')"
  >
    <div class="flex flex-col h-full overflow-hidden">
      <!-- 头部信息 -->
      <div
        class="flex items-center gap-3 px-4 py-3 border-b border-gray-100 shrink-0"
      >
        <a-tag :color="statusColor">{{ statusText }}</a-tag>
        <span class="text-sm text-gray-500 flex-1 truncate">{{ summary }}</span>
      </div>

      <!-- Diff 查看器 -->
      <div class="flex-1 overflow-hidden">
        <AuditDiffViewer v-if="content" :diffs="content.diffs" />
        <div
          v-else-if="loading"
          class="flex items-center justify-center h-full"
        >
          <a-spin />
        </div>
      </div>

      <!-- 底部操作（仅 pending 状态显示） -->
      <div
        v-if="displayStatus === 'pending'"
        class="flex items-center justify-between gap-3 px-4 py-3 border-t border-gray-100 shrink-0 bg-gray-50"
      >
        <div class="min-w-0 text-xs text-gray-500">
          {{ t('claw.compAuditViewModal.actionHint') }}
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <a-button danger @click="handleCancel">{{
            t('claw.compAuditViewModal.cancelMerge')
          }}</a-button>
          <a-button @click="openContinueModal">{{
            t('claw.compAuditViewModal.continueModify')
          }}</a-button>
          <a-button type="primary" @click="handleApprove">{{
            t('claw.compAuditViewModal.approve')
          }}</a-button>
        </div>
      </div>
    </div>
  </a-modal>
  <a-modal
    :open="continueModalOpen"
    :title="t('claw.compAuditViewModal.continueTitle')"
    width="var(--modal-width-default)"
    :ok-text="t('claw.compAuditViewModal.continueSubmit')"
    :cancel-text="t('claw.compAuditViewModal.continueCancel')"
    :ok-button-props="{ disabled: !continueMessage.trim() }"
    @ok="handleContinue"
    @cancel="closeContinueModal"
  >
    <div class="flex flex-col gap-3">
      <a-alert
        type="info"
        show-icon
        :message="t('claw.compAuditViewModal.continueInfo')"
      />
      <a-textarea
        v-model:value="continueMessage"
        :placeholder="t('claw.compAuditViewModal.continuePlaceholder')"
        :rows="8"
        class="text-sm"
      />
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import { message } from 'ant-design-vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import apiClient from '@/claw/api/client'
import AuditDiffViewer from '@/claw/components/AuditDiffViewer.vue'
import { testActionSet, testActionUnset } from '@/utils/test'

interface AuditContent {
  diffs: Record<string, string>
  summary: string
  review?: { continueMessage: string }
}

const props = withDefaults(
  defineProps<{
    open: boolean
    auditId?: number | null
    statusOverride?: 'approved' | 'rejected' | 'cancelled'
  }>(),
  {
    auditId: null,
    statusOverride: undefined,
  }
)

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'update:open', val: boolean): void
  (
    e: 'action',
    payload: { type: 'approve' | 'cancel' | 'continue'; message?: string }
  ): void
}>()

const loading = ref(false)
const status = ref<'pending' | 'approved' | 'rejected' | 'cancelled'>('pending')
const content = ref<AuditContent | null>(null)
const { t } = useI18n()
const continueModalOpen = ref(false)
const continueMessage = ref('')

const summary = computed(() => content.value?.summary ?? '')
const displayStatus = computed(() => props.statusOverride ?? status.value)

const statusColor = computed(() => {
  if (displayStatus.value === 'approved') return 'success'
  if (displayStatus.value === 'rejected') return 'error'
  if (displayStatus.value === 'cancelled') return 'default'
  return 'processing'
})

const statusText = computed(() => {
  if (displayStatus.value === 'approved')
    return t('claw.compAuditViewModal.statusApproved')
  if (displayStatus.value === 'rejected')
    return t('claw.compAuditViewModal.statusRejected')
  if (displayStatus.value === 'cancelled')
    return t('claw.compAuditViewModal.statusCancelled')
  return t('claw.compAuditViewModal.statusPending')
})

watch(
  () => props.open,
  async (val) => {
    if (val && props.auditId) {
      await fetchAudit()
    } else {
      content.value = null
      status.value = 'pending'
      closeContinueModal()
    }
  }
)

async function fetchAudit() {
  if (!props.auditId) return
  loading.value = true
  try {
    const res = await apiClient.post('/claw/agentAudit/get', {
      auditId: props.auditId,
    })
    const audit = res.data.data?.audit
    if (audit) {
      status.value = audit.status
      content.value = audit.content
    }
  } catch {
    message.error(t('claw.compAuditViewModal.loadFailed'))
  } finally {
    loading.value = false
  }
}

function handleCancel() {
  emit('action', { type: 'cancel' })
  emit('close')
}

function handleApprove() {
  emit('action', { type: 'approve' })
  emit('close')
}

function openContinueModal() {
  continueModalOpen.value = true
}

function closeContinueModal() {
  continueModalOpen.value = false
  continueMessage.value = ''
}

function handleContinue() {
  const messageText = continueMessage.value.trim()
  if (!messageText) return
  emit('action', { type: 'continue', message: messageText })
  closeContinueModal()
  emit('close')
}

onMounted(() => {
  testActionSet('audit.approve', () => handleApprove())
  testActionSet('audit.continue', () => openContinueModal())
  testActionSet('audit.fillContinue', (text: string) => {
    continueMessage.value = String(text ?? '')
  })
  testActionSet('audit.submitContinue', () => handleContinue())
  testActionSet('audit.cancel', () => handleCancel())
})
onUnmounted(() => {
  testActionUnset('audit.approve')
  testActionUnset('audit.continue')
  testActionUnset('audit.fillContinue')
  testActionUnset('audit.submitContinue')
  testActionUnset('audit.cancel')
})
</script>
