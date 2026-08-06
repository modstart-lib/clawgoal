<script setup lang="ts">
import {
  getWorkspaceHostList,
  type AiExecutorInfo,
  type WorkspaceHostRow,
} from '@/claw/api/workspaceHost'
import type { ExternalAgentConfig } from '@/types'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  modelValue: ExternalAgentConfig | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: ExternalAgentConfig | null]
}>()

const { t } = useI18n()
const loading = ref(false)
const hosts = ref<WorkspaceHostRow[]>([])

const config = computed<ExternalAgentConfig>({
  get() {
    return (
      props.modelValue ?? {
        workspaceHostId: -1,
        aiExecutorName: '',
        workdir: '',
        defaultModel: 'default',
      }
    )
  },
  set(value) {
    emit('update:modelValue', value)
  },
})

const selectedHost = computed(
  () =>
    hosts.value.find((item) => item.id === config.value.workspaceHostId) ?? null
)

const executors = computed<AiExecutorInfo[]>(() =>
  (selectedHost.value?.aiExecutors ?? []).filter(
    (item) => item.enable !== false
  )
)

const hostOptions = computed(() =>
  hosts.value.map((item) => ({
    label: `${item.title} (${item.status})`,
    value: item.id,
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
    (item) => item.name === config.value.aiExecutorName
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

function patchConfig(patch: Partial<ExternalAgentConfig>) {
  config.value = { ...config.value, ...patch }
}

function updateHost(workspaceHostId: number) {
  patchConfig({
    workspaceHostId,
    aiExecutorName: '',
    defaultModel: 'default',
  })
}

function updateExecutor(aiExecutorName: string) {
  const executor = executors.value.find((item) => item.name === aiExecutorName)
  const firstModel = (executor?.models ?? []).find(
    (item) => item.enable !== false
  )
  patchConfig({
    aiExecutorName,
    defaultModel: firstModel?.name ?? 'default',
  })
}

async function loadHosts() {
  loading.value = true
  try {
    hosts.value = await getWorkspaceHostList()
    if (!props.modelValue && hosts.value.length > 0) {
      patchConfig({ workspaceHostId: hosts.value[0].id })
    }
  } finally {
    loading.value = false
  }
}

watch(executors, (items) => {
  if (
    !config.value.aiExecutorName ||
    items.some((item) => item.name === config.value.aiExecutorName)
  ) {
    return
  }
  patchConfig({ aiExecutorName: '', defaultModel: 'default' })
})

onMounted(() => {
  loadHosts()
})
</script>

<template>
  <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
    <a-form-item :label="t('claw.agent.externalWorkspaceHost')" required>
      <a-select
        :value="config.workspaceHostId"
        :loading="loading"
        :options="hostOptions"
        class="w-full"
        @update:value="updateHost"
      />
    </a-form-item>
    <a-form-item :label="t('claw.agent.externalAiExecutor')" required>
      <a-select
        :value="config.aiExecutorName || undefined"
        :options="executorOptions"
        :placeholder="t('claw.agent.externalAiExecutorPlaceholder')"
        class="w-full"
        @update:value="updateExecutor"
      />
    </a-form-item>
    <a-form-item :label="t('claw.agent.externalWorkdir')" required>
      <a-input
        :value="config.workdir"
        :placeholder="t('claw.agent.externalWorkdirPlaceholder')"
        @update:value="patchConfig({ workdir: $event })"
      />
    </a-form-item>
    <a-form-item :label="t('claw.agent.externalDefaultModel')" required>
      <a-select
        :value="config.defaultModel"
        :options="modelOptions"
        class="w-full"
        @update:value="patchConfig({ defaultModel: $event })"
      />
    </a-form-item>
  </div>
</template>
