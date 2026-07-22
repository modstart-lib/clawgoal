<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import LiveLogViewer from '@/components/LiveLogViewer.vue'
import EmptyState from '@/components/EmptyState.vue'
import ModelPromptEditor from '@/components/ModelPromptEditor.vue'
import {
  testRunAgentWorkflowSetting,
  type AgentWorkflowSettingRecord,
  type WorkflowInputField,
} from '../../../api/agentWorkflowSetting'
import {
  fetchWorkflowLogContent,
  getWorkflowLog,
  type WorkflowLogDetail,
} from '../../Workflow/api/workflowLog'

const props = defineProps<{
  open: boolean
  agentId: number
  record: AgentWorkflowSettingRecord | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const { t } = useI18n()

const values = ref<Record<string, unknown>>({})
const running = ref(false)
const logId = ref(0)
const resultStatus = ref('')
const resultSummary = ref('')
const logDetail = ref<WorkflowLogDetail | null>(null)
const viewerKey = ref(0)
let pollTimer: ReturnType<typeof setInterval> | null = null

const agentFillFieldNames = computed(
  () =>
    new Set([
      ...(props.record?.agentFillInputs ?? []),
      ...((props.record?.inputSchema ?? [])
        .filter((field) => field.agentFill === true)
        .map((field) => field.name) ?? []),
    ])
)

const testFields = computed(() =>
  (props.record?.inputSchema ?? []).filter((field) =>
    agentFillFieldNames.value.has(field.name)
  )
)

const resultJson = computed(() => {
  const nodes = Array.isArray(logDetail.value?.data?.nodes)
    ? logDetail.value?.data?.nodes
    : []
  const outputs = nodes
    .map((node: any) => ({
      node: node.properties?.title || node.type || node.id,
      outputs: node.properties?.runOutputs,
    }))
    .filter((item: any) => item.outputs && Object.keys(item.outputs).length > 0)
  if (outputs.length === 0) return ''
  return JSON.stringify(outputs, null, 2)
})

const statusType = computed(() => {
  if (resultStatus.value === 'success') return 'success'
  if (resultStatus.value === 'failed') return 'error'
  if (resultStatus.value === 'paused') return 'warning'
  if (resultStatus.value === 'cancelled') return 'default'
  return 'processing'
})

function buildValues(record: AgentWorkflowSettingRecord | null) {
  const next: Record<string, unknown> = {}
  const names = new Set([
    ...(record?.agentFillInputs ?? []),
    ...((record?.inputSchema ?? [])
      .filter((field) => field.agentFill === true)
      .map((field) => field.name) ?? []),
  ])
  for (const field of record?.inputSchema ?? []) {
    if (!names.has(field.name)) continue
    const saved = record?.presetInputs?.[field.name]
    if (field.dataType === 'boolean') {
      next[field.name] = saved ?? field.defaultValue ?? false
    } else {
      next[field.name] = saved ?? field.defaultValue ?? ''
    }
  }
  return next
}

function resetRunState() {
  stopPoll()
  running.value = false
  logId.value = 0
  resultStatus.value = ''
  resultSummary.value = ''
  logDetail.value = null
  viewerKey.value = Date.now()
}

watch(
  () => [props.open, props.record] as const,
  ([open, record]) => {
    if (!open) {
      resetRunState()
      return
    }
    values.value = buildValues(record)
    resetRunState()
  },
  { immediate: true }
)

function updateValue(name: string, value: unknown) {
  values.value = { ...values.value, [name]: value }
}

function getTextValue(name: string): string {
  const value = values.value[name]
  return value == null ? '' : String(value)
}

function getBooleanValue(name: string): boolean {
  const value = values.value[name]
  return value === true || value === 'true'
}

function getSelectOptions(field: WorkflowInputField) {
  if (Array.isArray(field.options)) {
    return field.options.map((value) => ({
      label: String(value),
      value: String(value),
    }))
  }
  if (!field.option) return []
  return field.option
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => ({ label: value, value }))
}

function normalizeInputValue(field: WorkflowInputField, value: unknown) {
  if (field.dataType !== 'array' && field.dataType !== 'object') return value
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (!text) return field.dataType === 'array' ? [] : {}
  try {
    return JSON.parse(text)
  } catch {
    return value
  }
}

function buildInputs() {
  const inputs: Record<string, unknown> = {}
  for (const field of testFields.value) {
    inputs[field.name] = normalizeInputValue(field, values.value[field.name])
  }
  return inputs
}

function stopPoll() {
  if (!pollTimer) return
  clearInterval(pollTimer)
  pollTimer = null
}

async function refreshResult() {
  if (!logId.value) return
  const detail = await getWorkflowLog(logId.value)
  logDetail.value = detail
  resultStatus.value = detail.status
  resultSummary.value = detail.statusMsg || ''
  if (!['running', 'paused'].includes(detail.status)) {
    running.value = false
    stopPoll()
  }
}

function startResultPoll() {
  stopPoll()
  void refreshResult()
  pollTimer = setInterval(() => void refreshResult(), 2000)
}

function fetchLog(startOffset: number) {
  if (!logId.value) return Promise.resolve({ content: '', done: true })
  return fetchWorkflowLogContent(logId.value, startOffset)
}

async function runTest() {
  if (!props.record) return
  running.value = true
  logId.value = 0
  logDetail.value = null
  resultStatus.value = 'running'
  resultSummary.value = ''
  viewerKey.value = Date.now()
  stopPoll()
  try {
    const result = await testRunAgentWorkflowSetting({
      agentId: props.agentId,
      workflowName: props.record.workflowName,
      inputs: buildInputs(),
    })
    logId.value = Number(result.logId || 0)
    resultStatus.value = result.status
    resultSummary.value = result.summary || ''
    if (logId.value > 0) startResultPoll()
    else running.value = false
  } catch (err: unknown) {
    running.value = false
    resultStatus.value = 'failed'
    resultSummary.value =
      err instanceof Error ? err.message : t('claw.agent.operationFailed')
    message.error(resultSummary.value)
  }
}

onBeforeUnmount(stopPoll)
</script>

<template>
  <a-modal
    :open="open"
    :title="record?.workflowTitle || record?.workflowName || ''"
    width="var(--modal-width-large)"
    :body-style="{ minHeight: 'var(--modal-height-large)' }"
    :footer="null"
    @update:open="emit('update:open', $event)"
  >
    <div v-if="record" class="space-y-4">
      <div class="rounded-lg border border-gray-200 p-3">
        <div class="mb-3 text-sm font-medium text-gray-700">
          {{ t('claw.agent.workflowTestInputs') }}
        </div>
        <EmptyState
          v-if="testFields.length === 0"
          :description="t('claw.agent.workflowTestNoInputs')"
        />
        <a-form v-else layout="vertical">
          <a-form-item v-for="field in testFields" :key="field.name">
            <template #label>
              <span>{{ field.title || field.name }}</span>
            </template>
            <a-textarea
              v-if="
                field.widget === 'textarea' ||
                field.widget === 'jsonEditor' ||
                field.dataType === 'array' ||
                field.dataType === 'object'
              "
              :value="getTextValue(field.name)"
              :placeholder="String(field.defaultValue ?? '')"
              :auto-size="{ minRows: 3, maxRows: 8 }"
              @update:value="updateValue(field.name, $event)"
            />
            <a-select
              v-else-if="
                field.widget === 'select' || field.widget === 'multiSelect'
              "
              :value="values[field.name]"
              :mode="field.widget === 'multiSelect' ? 'multiple' : undefined"
              :options="getSelectOptions(field)"
              :placeholder="String(field.defaultValue ?? '')"
              @update:value="updateValue(field.name, $event)"
            />
            <a-switch
              v-else-if="
                field.widget === 'switch' || field.dataType === 'boolean'
              "
              :checked="getBooleanValue(field.name)"
              @update:checked="updateValue(field.name, $event)"
            />
            <ModelPromptEditor
              v-else-if="field.widget === 'modelPromptEditor'"
              :item-key="field.name"
              :title="field.title || field.name"
              :description="field.description"
              :model-value="getTextValue(field.name)"
              @update:model-value="updateValue(field.name, $event)"
            />
            <a-input
              v-else
              :value="getTextValue(field.name)"
              :placeholder="String(field.defaultValue ?? '')"
              @update:value="updateValue(field.name, $event)"
            />
            <div v-if="field.description" class="mt-1 text-xs text-gray-400">
              {{ field.description }}
            </div>
          </a-form-item>
        </a-form>
        <div class="mt-3 flex justify-end">
          <a-button type="primary" :loading="running" @click="runTest">
            {{ t('claw.agent.workflowTestRun') }}
          </a-button>
        </div>
      </div>

      <div v-if="resultStatus" class="rounded-lg border border-gray-200 p-3">
        <div class="mb-2 flex items-center gap-2 text-sm">
          <a-badge :status="statusType" />
          <span class="font-medium text-gray-700">
            {{ t('claw.agent.workflowTestResult') }}
          </span>
          <span class="font-mono text-xs text-gray-400">
            {{ resultStatus }}
          </span>
          <span v-if="logId" class="ml-auto font-mono text-xs text-gray-400">
            #{{ logId }}
          </span>
        </div>
        <div v-if="resultSummary" class="mb-3 text-xs text-gray-500">
          {{ resultSummary }}
        </div>
        <pre
          v-if="resultJson"
          class="max-h-48 overflow-auto rounded bg-gray-950 p-3 text-xs text-gray-100"
          >{{ resultJson }}</pre
        >
      </div>

      <div v-if="logId" class="rounded-lg border border-gray-200 p-3">
        <div class="mb-2 text-sm font-medium text-gray-700">
          {{ t('claw.agent.workflowTestLogs') }}
        </div>
        <LiveLogViewer
          :key="viewerKey"
          :fetch-fn="fetchLog"
          :active="running"
          max-height="34vh"
          :placeholder="t('claw.agent.workflowTestNoLogs')"
        />
      </div>
    </div>
  </a-modal>
</template>
