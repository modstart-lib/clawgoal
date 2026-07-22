<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  getWorkspaceHostList,
  type AiExecutorInfo,
  type WorkspaceHostRow,
} from '@/claw/api/workspaceHost'

const props = defineProps<{
  values: Record<string, unknown>
}>()

const emit = defineEmits<{
  update: [name: string, value: string]
}>()

const { t } = useI18n()
const loading = ref(false)
const hosts = ref<WorkspaceHostRow[]>([])

const hostValue = computed(() => String(props.values.workspaceHost ?? '-1'))
const executorValue = computed(() => String(props.values.aiExecutor ?? ''))
const modelValue = computed(() => String(props.values.model ?? 'default'))

const selectedHost = computed(
  () => hosts.value.find((item) => String(item.id) === hostValue.value) ?? null
)

const executors = computed<AiExecutorInfo[]>(() =>
  (selectedHost.value?.aiExecutors ?? []).filter(
    (item) => item.enable !== false
  )
)

const hostOptions = computed(() =>
  hosts.value.map((item) => ({
    label: `${item.title} (${item.status})`,
    value: String(item.id),
  }))
)

const executorOptions = computed(() =>
  executors.value.map((item) => ({
    label: item.title || item.name,
    value: item.name,
  }))
)

const modelOptions = computed(() => {
  const executor = executors.value.find(
    (item) => item.name === executorValue.value
  )
  const models = (executor?.models ?? []).filter(
    (item) => item.enable !== false
  )
  if (models.length === 0) {
    return [{ label: 'default', value: 'default' }]
  }
  return models.map((item) => ({
    label: item.title || item.name,
    value: item.name,
  }))
})

function updateHost(value: string) {
  emit('update', 'workspaceHost', value)
  emit('update', 'aiExecutor', '')
  emit('update', 'model', 'default')
}

function updateExecutor(value: string) {
  emit('update', 'aiExecutor', value)
  const executor = executors.value.find((item) => item.name === value)
  const firstModel = (executor?.models ?? []).find(
    (item) => item.enable !== false
  )
  emit('update', 'model', firstModel?.name ?? 'default')
}

async function loadHosts() {
  loading.value = true
  try {
    hosts.value = await getWorkspaceHostList()
  } finally {
    loading.value = false
  }
}

watch(executors, (items) => {
  if (
    !executorValue.value ||
    items.some((item) => item.name === executorValue.value)
  ) {
    return
  }
  emit('update', 'aiExecutor', '')
  emit('update', 'model', 'default')
})

onMounted(() => {
  loadHosts()
})
</script>

<template>
  <div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
    <a-form-item :label="t('claw.agent.workflowWorkspaceHost')">
      <a-select
        :value="hostValue"
        :loading="loading"
        :options="hostOptions"
        class="w-full"
        @update:value="updateHost"
      />
    </a-form-item>
    <a-form-item :label="t('claw.agent.workflowAiExecutor')">
      <a-select
        :value="executorValue || undefined"
        :options="executorOptions"
        :placeholder="t('claw.agent.workflowAiExecutorPlaceholder')"
        class="w-full"
        allow-clear
        @update:value="updateExecutor($event || '')"
      />
    </a-form-item>
    <a-form-item :label="t('claw.agent.workflowExecutorModel')">
      <a-select
        :value="modelValue"
        :options="modelOptions"
        class="w-full"
        @update:value="emit('update', 'model', $event)"
      />
    </a-form-item>
  </div>
</template>
