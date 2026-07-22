<script setup lang="ts">
import { ref } from 'vue'
import WorkflowLogViewModal from '@/components/workflow/WorkflowLogViewModal.vue'
import { resumeWorkflow } from './api/workflow'
import { fetchWorkflowLogContent, getWorkflowLog } from './api/workflowLog'
import { useWorkflowWs } from './composables/useWorkflowWs'
import './setup'

const modalRef = ref<InstanceType<typeof WorkflowLogViewModal> | null>(null)
defineProps<{ allowAsksAction?: boolean }>()

function show(logId: number) {
  modalRef.value?.show(logId)
}

defineExpose({ show })
</script>

<template>
  <WorkflowLogViewModal
    ref="modalRef"
    :get-log="getWorkflowLog"
    :fetch-log-content="fetchWorkflowLogContent"
    :resume-workflow="resumeWorkflow"
    :create-ws="useWorkflowWs"
    :allow-asks-action="allowAsksAction"
  />
</template>
