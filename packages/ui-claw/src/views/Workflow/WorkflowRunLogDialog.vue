<script setup lang="ts">
import { computed, ref } from 'vue'
import LiveLogViewer from '@/components/LiveLogViewer.vue'
import { fetchWorkflowLogContent } from './api/workflowLog'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const visible = ref(false)
const logId = ref(0)
const active = ref(false)
const viewerKey = ref(0)

const title = computed(() =>
  logId.value
    ? `${t('flow.runLog.title')} #${logId.value}`
    : t('flow.runLog.title')
)

function show(id: number, isActive = false) {
  logId.value = id
  active.value = isActive
  viewerKey.value = Date.now()
  visible.value = true
}

function fetchLog(startOffset: number) {
  if (!logId.value) return Promise.resolve({ content: '', done: true })
  return fetchWorkflowLogContent(logId.value, startOffset)
}

defineExpose({ show })
</script>

<template>
  <a-modal
    v-model:open="visible"
    :title="title"
    :footer="null"
    width="var(--modal-width-large)"
    :body-style="{ padding: '12px' }"
  >
    <LiveLogViewer
      :key="viewerKey"
      :fetch-fn="fetchLog"
      :active="active"
      max-height="70vh"
      :placeholder="$t('flow.runLog.empty')"
    />
  </a-modal>
</template>
