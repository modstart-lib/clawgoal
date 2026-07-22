<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { message } from 'ant-design-vue'
import Save from '~icons/lucide/save'
import SlidersHorizontal from '~icons/lucide/sliders-horizontal'
import Brain from '~icons/lucide/brain'
import ConfigModelSelector from '@/views/Config/ConfigModelSelector.vue'
import EmptyState from '@/components/EmptyState.vue'
import WorkflowHostExecutorSelector from './WorkflowHostExecutorSelector.vue'
import ModelPromptEditor from '@/components/ModelPromptEditor.vue'
import {
  editAgentWorkflowSetting,
  type AgentWorkflowSettingRecord,
  type WorkflowInputField,
} from '../../../api/agentWorkflowSetting'

const props = defineProps<{
  open: boolean
  agentId: number
  record: AgentWorkflowSettingRecord | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  saved: []
}>()

const { t } = useI18n()

const enabled = ref(true)
const values = ref<Record<string, unknown>>({})
const agentFillInputs = ref<string[]>([])
const modelOverrides = ref<Record<string, any>>({})
const saving = ref(false)
const showPresetParam = computed(
  () => hasHostExecutorFields.value || presetFields.value.length > 0
)
const showModelConfig = computed(() => modelSlots.value.length > 0)
const activeTab = ref('presetParam')

const inputSchema = computed(() => props.record?.inputSchema ?? [])
const modelSlots = computed(() => Object.keys(props.record?.models ?? {}))
const hostExecutorFieldNames = ['workspaceHost', 'aiExecutor', 'model']
const hasHostExecutorFields = computed(() =>
  hostExecutorFieldNames.every((name) =>
    inputSchema.value.some((field) => field.name === name)
  )
)
const presetFields = computed(() =>
  inputSchema.value.filter(
    (field) =>
      !(
        hasHostExecutorFields.value &&
        hostExecutorFieldNames.includes(field.name)
      )
  )
)

function createDefaultModelConfig() {
  return {
    name: 'default',
    temperature: 0.3,
    maxTokens: 4096,
    systemPrompt: '',
  }
}

function normalizeModelConfig(model: any) {
  const base = model && typeof model === 'object' ? model : { name: model }
  return {
    ...createDefaultModelConfig(),
    ...base,
    name: base?.name ?? 'default',
  }
}

function buildValues(record: AgentWorkflowSettingRecord | null) {
  const next: Record<string, unknown> = {}
  for (const field of record?.inputSchema ?? []) {
    const saved = record?.presetInputs?.[field.name]
    if (field.dataType === 'boolean') {
      next[field.name] = saved ?? field.defaultValue ?? false
    } else {
      next[field.name] = saved ?? field.defaultValue ?? ''
    }
  }
  return next
}

function buildAgentFillInputs(record: AgentWorkflowSettingRecord | null) {
  const defaults = (record?.inputSchema ?? [])
    .filter((field) => field.agentFill === true)
    .map((field) => field.name)
  return [...new Set([...(record?.agentFillInputs ?? []), ...defaults])]
}

function buildModelOverrides(record: AgentWorkflowSettingRecord | null) {
  const next: Record<string, any> = {}
  for (const [slot, model] of Object.entries(record?.models ?? {})) {
    next[slot] = normalizeModelConfig({
      ...(typeof model === 'object' && model ? model : { name: model }),
      ...(record?.modelOverrides?.[slot] ?? {}),
    })
  }
  return next
}

watch(
  () => props.record,
  (record) => {
    enabled.value = record?.enable ?? true
    values.value = buildValues(record)
    agentFillInputs.value = buildAgentFillInputs(record)
    modelOverrides.value = buildModelOverrides(record)
    if (showPresetParam.value) {
      activeTab.value = 'presetParam'
    } else if (showModelConfig.value) {
      activeTab.value = 'modelConfig'
    } else {
      activeTab.value = 'presetParam'
    }
  },
  { immediate: true }
)

function updateValue(name: string, value: unknown) {
  values.value = { ...values.value, [name]: value }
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

function getTextValue(name: string): string {
  const value = values.value[name]
  return value == null ? '' : String(value)
}

function getBooleanValue(name: string): boolean {
  const value = values.value[name]
  if (value === true || value === 'true') return true
  return false
}

function isAgentFill(name: string): boolean {
  return agentFillInputs.value.includes(name)
}

function updateAgentFill(name: string, checked: boolean) {
  agentFillInputs.value = checked
    ? [...new Set([...agentFillInputs.value, name])]
    : agentFillInputs.value.filter((item) => item !== name)
}

async function save() {
  if (!props.record) return
  saving.value = true
  try {
    await editAgentWorkflowSetting({
      agentId: props.agentId,
      workflowName: props.record.workflowName,
      enable: enabled.value,
      presetInputs: values.value,
      agentFillInputs: agentFillInputs.value,
      modelOverrides: modelOverrides.value,
    })
    message.success(t('claw.agent.workflowSettingSaved'))
    emit('saved')
    emit('update:open', false)
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : t('common.saveFailed'))
  } finally {
    saving.value = false
  }
}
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
    <div v-if="record" class="space-y-4 pt-4">
      <div class="flex gap-4">
        <a-tabs
          v-model:active-key="activeTab"
          tab-position="left"
          class="w-40 shrink-0"
        >
          <a-tab-pane v-if="showPresetParam" key="presetParam">
            <template #tab>
              <div class="inline-flex items-center gap-1">
                <SlidersHorizontal class="w-4 h-4" aria-hidden="true" />
                {{ t('claw.agent.workflowPresetParam') }}
              </div>
            </template>
          </a-tab-pane>
          <a-tab-pane v-if="showModelConfig" key="modelConfig">
            <template #tab>
              <div class="inline-flex items-center gap-1">
                <Brain class="w-4 h-4" aria-hidden="true" />
                {{ t('claw.agent.workflowModelConfig') }}
              </div>
            </template>
          </a-tab-pane>
        </a-tabs>

        <div class="min-w-0 flex-1">
          <div v-if="activeTab === 'presetParam'">
            <a-form layout="vertical">
              <WorkflowHostExecutorSelector
                v-if="hasHostExecutorFields"
                :values="values"
                @update="updateValue"
              />
              <a-form-item v-for="field in presetFields" :key="field.name">
                <template #label>
                  <div class="inline-flex items-center gap-2">
                    <span>{{ field.title || field.name }}</span>
                    <a-checkbox
                      :checked="isAgentFill(field.name)"
                      class="text-xs!"
                      @update:checked="updateAgentFill(field.name, $event)"
                    >
                      {{ t('claw.agent.workflowAgentFill') }}
                    </a-checkbox>
                  </div>
                </template>
                <div class="space-y-2">
                  <a-textarea
                    v-if="
                      field.widget === 'textarea' ||
                      field.widget === 'jsonEditor'
                    "
                    :value="getTextValue(field.name)"
                    :placeholder="String(field.defaultValue ?? '')"
                    :auto-size="{ minRows: 3, maxRows: 8 }"
                    @update:value="updateValue(field.name, $event)"
                  />
                  <a-select
                    v-else-if="
                      field.widget === 'select' ||
                      field.widget === 'multiSelect'
                    "
                    :value="values[field.name]"
                    :mode="
                      field.widget === 'multiSelect' ? 'multiple' : undefined
                    "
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
                </div>
                <div
                  v-if="field.description"
                  class="text-xs text-gray-400 mt-1"
                >
                  {{ field.description }}
                </div>
              </a-form-item>
            </a-form>
          </div>

          <div v-else>
            <a-tabs v-if="modelSlots.length > 0" type="card">
              <a-tab-pane v-for="slot in modelSlots" :key="slot" :tab="slot">
                <a-form layout="vertical">
                  <a-form-item :label="t('claw.agent.workflowLabelModel')">
                    <ConfigModelSelector
                      v-model:value="modelOverrides[slot].name"
                    />
                  </a-form-item>
                  <div class="grid grid-cols-2 gap-x-3">
                    <a-form-item :label="t('claw.agent.temperatureLabel')">
                      <a-input-number
                        v-model:value="modelOverrides[slot].temperature"
                        :min="0"
                        :max="2"
                        :step="0.1"
                        :precision="1"
                        class="w-full"
                      />
                    </a-form-item>
                    <a-form-item :label="t('claw.agent.maxTokensLabel')">
                      <a-input-number
                        v-model:value="modelOverrides[slot].maxTokens"
                        :min="1"
                        :max="128000"
                        :step="256"
                        class="w-full"
                      />
                    </a-form-item>
                  </div>
                  <a-form-item :label="t('claw.agent.systemPromptLabel')">
                    <a-textarea
                      v-model:value="modelOverrides[slot].systemPrompt"
                      :auto-size="{ minRows: 4, maxRows: 10 }"
                      class="font-mono text-xs!"
                    />
                  </a-form-item>
                </a-form>
              </a-tab-pane>
            </a-tabs>
            <EmptyState
              v-else
              :description="t('claw.agent.workflowModelEmpty')"
            />
          </div>

          <div class="flex justify-start gap-2 pt-2">
            <a-button type="primary" :loading="saving" @click="save">
              <div class="inline-flex items-center gap-1">
                <Save class="w-4 h-4" aria-hidden="true" />
                {{ t('claw.agent.saveBtn') }}
              </div>
            </a-button>
          </div>
        </div>
      </div>
    </div>
  </a-modal>
</template>
