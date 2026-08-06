<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Sparkles,
  Pencil,
  MousePointerClick,
  X,
  Type,
  Braces,
  List,
  Box,
  Hash,
  CheckCircle,
} from 'lucide-vue-next'
import { message } from 'ant-design-vue'
import { setNodePropertiesById } from '../core/global'
import { dispatchAsksAction } from '@/composables/asksActionBus'
import { FunctionCallNode, builtinNodes, nativeNodes, userNodes } from '../base'
import { nodeIconMap, DefaultNodeIcon } from '../core/nodeIconMap'
import VariableInput from './VariableInput.vue'
import VariableTextareaInput from './VariableTextareaInput.vue'
import FlowFilePreviewButton from './FlowFilePreviewButton.vue'
import CodeEditor from '@/components/CodeEditor.vue'
import MarkdownEditor from '@/components/MarkdownEditor.vue'
import { chatWithModel } from '@/api/model'
import { copyText, safeJsonParse } from '@/utils/utils'
import { testActionSet, testActionUnset } from '@/utils/test'

const { t } = useI18n()

const PREVIEW_EXTS = new Set([
  'mp4',
  'webm',
  'mov',
  'avi',
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'bmp',
  'mp3',
  'wav',
  'ogg',
  'aac',
  'flac',
  'm4a',
])
function isPreviewablePath(val: unknown): val is string {
  if (typeof val !== 'string') return false
  if (!val.startsWith('/')) return false
  const ext = val.split('.').pop()?.toLowerCase() ?? ''
  return PREVIEW_EXTS.has(ext)
}

const props = defineProps<{
  open?: boolean
  selectedNodeId: string | null
  selectedNodeProperties: any
  readonly?: boolean
}>()

const emit = defineEmits<{ close: [] }>()

const allNodeDefs = computed(() => [
  ...builtinNodes,
  ...nativeNodes,
  ...userNodes,
  FunctionCallNode,
])

const nodeIcon = computed(
  () =>
    nodeIconMap[props.selectedNodeProperties?.type] ??
    nodeIconMap[props.selectedNodeProperties?.data?.functionCallName] ??
    DefaultNodeIcon
)

const nodeDef = computed(() =>
  allNodeDefs.value.find((n) => {
    const type = props.selectedNodeProperties?.type
    const functionCallName =
      props.selectedNodeProperties?.data?.functionCallName
    return (
      n.type === type ||
      (type === 'FunctionCall' && n.type === functionCallName)
    )
  })
)

const configComponent = computed(() => nodeDef.value?.configComponent)
const showSmartConfig = computed(
  () => !props.readonly && props.selectedNodeProperties?.type !== 'End'
)

const localProperties = ref<any>(null)
const activePanelTab = ref<'config' | 'result'>('config')
watch(
  () => [props.selectedNodeId, props.selectedNodeProperties] as const,
  (newVal, oldVal) => {
    const [nodeId, v] = newVal
    const oldNodeId = oldVal?.[0]
    localProperties.value = v ? { ...v } : null
    if (nodeId !== oldNodeId) activePanelTab.value = 'config'
  },
  { immediate: true }
)

const editTitleModalVisible = ref(false)
const editTitleValue = ref('')

function openEditTitleModal() {
  editTitleValue.value = localProperties.value?.title || ''
  editTitleModalVisible.value = true
}

function confirmEditTitleModal() {
  if (props.selectedNodeId && editTitleValue.value.trim()) {
    setNodePropertiesById(props.selectedNodeId, {
      title: editTitleValue.value.trim(),
    })
  }
  editTitleModalVisible.value = false
}

function onUpdateProperties(updates: any) {
  if (!props.selectedNodeId) return
  setNodePropertiesById(props.selectedNodeId, updates)
}

function updateInputField(fieldName: string, value: unknown) {
  const fields = Array.isArray(localProperties.value?.inputFields)
    ? structuredClone(localProperties.value.inputFields)
    : []
  const field = fields.find((item: any) => item.name === fieldName)
  if (field) field.value = value
  onUpdateProperties({ inputFields: fields })
}

function fieldWidget(field: any) {
  return field?.widget || 'input'
}

function fieldDataType(field: any) {
  return (
    field?.dataType ||
    (fieldWidget(field) === 'fileListPicker' ? 'array' : 'string')
  )
}

function fieldTitle(
  fieldName: string,
  fields: any[] | undefined | null
): string {
  if (!fields) return fieldName
  const field = fields.find((f: any) => f.name === fieldName)
  return field?.title || fieldName
}

function fieldDataTypeIcon(field: any) {
  const type = fieldDataType(field)
  if (type === 'object') return Braces
  if (type === 'array') return List
  if (type === 'string') return Type
  if (type === 'number') return Hash
  if (type === 'boolean') return CheckCircle
  return Box
}

function handleAsksAction() {
  dispatchAsksAction()
}

function copyRef(fieldName: string) {
  const title = props.selectedNodeProperties?.title
  copyText(`\${${title}.${fieldName}}`, t('common.copied'))
}

const hasRunRecord = computed(() => {
  const p = localProperties.value
  return (
    !!p &&
    ((p.status && p.status !== 'idle') ||
      Object.keys(p.runInputs ?? {}).length > 0 ||
      Object.keys(p.runOutputs ?? {}).length > 0 ||
      Object.keys(p.runData ?? {}).length > 0 ||
      (p.meta && Object.keys(p.meta).length > 0))
  )
})

const displayRunInputs = computed<Record<string, any>>(() => {
  const properties = localProperties.value
  if (!properties) return {}
  if (Object.keys(properties.runInputs ?? {}).length > 0) {
    return properties.runInputs
  }
  if (properties.type !== 'Start') return {}
  const fields = Array.isArray(properties.inputFields)
    ? properties.inputFields
    : Array.isArray(properties.data?.inputFields)
      ? properties.data.inputFields
      : []
  return fields.reduce((result: Record<string, any>, field: any) => {
    const value = field?.value ?? field?.defaultValue
    if (field?.name && value !== undefined) result[field.name] = value
    return result
  }, {})
})

const showRunResult = computed(
  () => props.readonly || activePanelTab.value === 'result'
)

const showConfig = computed(
  () => !props.readonly && activePanelTab.value === 'config'
)

const smartOpen = ref(false)
const smartText = ref('')
const smartLoading = ref(false)

async function handleSmartConfig() {
  if (!smartText.value.trim()) return
  smartLoading.value = true
  try {
    const def = nodeDef.value
    const nodeType = def?.title || props.selectedNodeProperties?.type || ''
    const propsJson = JSON.stringify(props.selectedNodeProperties, null, 2)
    const systemPrompt = t('workflowEditor.smartConfigSystemPrompt', {
      nodeType,
      props: propsJson,
    })
    const res = await chatWithModel({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: smartText.value.trim() },
      ],
    })
    const content = res.message.content.trim()
    const jsonStr = content
      .replace(/^```(?:json)?\n?/, '')
      .replace(/\n?```$/, '')
    const updates = safeJsonParse(jsonStr, {})
    onUpdateProperties(updates)
    smartOpen.value = false
    smartText.value = ''
    message.success(t('workflowEditor.smartConfigApplied'))
  } catch (e: any) {
    message.error(
      t('workflowEditor.parseFailed') +
        (e?.message || t('workflowEditor.unknownError'))
    )
  } finally {
    smartLoading.value = false
  }
}

onMounted(() => {
  testActionSet('node.smartConfig.open', () => {
    smartOpen.value = true
  })
  testActionSet('node.smartConfig.close', async () => {
    smartOpen.value = false
    await nextTick()
  })
  testActionSet('node.editTitle.open', () => {
    openEditTitleModal()
  })
  testActionSet('node.editTitle.fill', (val: string) => {
    editTitleValue.value = val
  })
  testActionSet('node.editTitle.submit', () => {
    confirmEditTitleModal()
  })
})

onUnmounted(() => {
  testActionUnset('node.smartConfig.open')
  testActionUnset('node.smartConfig.close')
  testActionUnset('node.editTitle.open')
  testActionUnset('node.editTitle.fill')
  testActionUnset('node.editTitle.submit')
})
</script>

<template>
  <aside
    v-if="open && !!(selectedNodeId && localProperties)"
    class="absolute right-6 top-6 bottom-6 z-30 flex w-[380px] min-w-[320px] max-w-[42vw] flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-2xl"
    data-testid="workflow-node-config-panel"
    @mousedown.stop
  >
    <div v-if="localProperties" class="flex min-h-0 flex-1 flex-col bg-white">
      <!-- Header -->
      <div class="relative px-3 py-2 border-b border-gray-100">
        <div class="flex min-w-0 items-center gap-2 pr-28">
          <component
            :is="nodeIcon"
            class="w-4 h-4 shrink-0 text-gray-600"
            aria-hidden="true"
          />
          <!-- 标题展示 -->
          <span class="min-w-0 flex-1 text-sm font-medium truncate">{{
            localProperties.title
          }}</span>
        </div>
        <div class="absolute right-2 top-1.5 flex shrink-0 items-center gap-1">
          <a-tooltip v-if="!props.readonly" :title="t('common.edit')">
            <a-button
              type="text"
              class="inline-flex shrink-0 items-center justify-center !px-2"
              :aria-label="t('common.edit')"
              @click="openEditTitleModal"
            >
              <Pencil class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>
          <a-tooltip
            v-if="showSmartConfig"
            :title="t('workflowEditor.smartConfig')"
          >
            <a-button
              type="text"
              class="inline-flex shrink-0 items-center justify-center !px-2 !text-purple-600 hover:!bg-purple-50"
              :aria-label="t('workflowEditor.smartConfig')"
              @click="smartOpen = true"
            >
              <Sparkles class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>
          <a-tooltip :title="t('common.close')">
            <a-button
              type="text"
              class="inline-flex shrink-0 items-center justify-center !px-2"
              :aria-label="t('common.close')"
              @click="emit('close')"
            >
              <X class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>
        </div>
        <!-- 原始类型说明 -->
        <div v-if="nodeDef?.title" class="text-xs text-gray-400 mt-1 ml-6">
          {{ nodeDef.title }}
        </div>
        <!-- 暂停时处理选择按钮 -->
        <div
          v-if="
            localProperties.status === 'pause' &&
            localProperties.type === 'Asks'
          "
          class="mt-2"
        >
          <a-button
            type="primary"
            class="inline-flex items-center gap-1"
            @click="handleAsksAction"
          >
            <div class="inline-flex items-center gap-1">
              <MousePointerClick class="w-4 h-4" aria-hidden="true" />{{
                t('workflowEditor.handleSelect')
              }}
            </div>
          </a-button>
        </div>
      </div>
      <div v-if="!props.readonly && hasRunRecord" class="px-3 pt-2">
        <a-tabs
          v-model:active-key="activePanelTab"
          size="small"
          :tab-bar-gutter="24"
        >
          <a-tab-pane key="config" :tab="t('workflowEditor.nodeConfig')" />
          <a-tab-pane
            v-if="hasRunRecord"
            key="result"
            :tab="t('workflowEditor.runResult')"
          />
        </a-tabs>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto">
        <!-- 运行数据（只读模式下） -->
        <template v-if="showRunResult">
          <div
            v-if="localProperties.status && localProperties.status !== 'idle'"
            class="p-3 border-b border-gray-100"
          >
            <div class="text-xs font-medium text-gray-400 mb-2">
              {{ t('workflowEditor.runStatus') }}
            </div>
            <div class="flex items-center gap-2">
              <span
                :class="{
                  'text-blue-500': localProperties.status === 'running',
                  'text-green-600':
                    localProperties.status === 'success' ||
                    localProperties.status === 'success_ignore',
                  'text-red-500': localProperties.status === 'error',
                  'text-gray-400': localProperties.status === 'idle',
                }"
                class="text-xs font-medium"
              >
                {{
                  localProperties.status === 'running'
                    ? t('workflowEditor.runStatusRunning')
                    : localProperties.status === 'success'
                      ? t('workflowEditor.runStatusSuccess')
                      : localProperties.status === 'success_ignore'
                        ? t('workflowEditor.runStatusSkip')
                        : localProperties.status === 'error'
                          ? t('workflowEditor.runStatusFail')
                          : localProperties.status
                }}
              </span>
              <span
                v-if="localProperties.statusMsg"
                class="text-xs text-red-400"
                >{{ localProperties.statusMsg }}</span
              >
            </div>
          </div>
          <div
            v-if="
              localProperties.type !== 'Start' &&
              Object.keys(displayRunInputs).length
            "
            class="p-3 border-b border-gray-100"
          >
            <div class="text-xs font-medium text-gray-400 mb-2">
              {{ t('workflowEditor.inputData') }}
            </div>
            <div v-for="(val, key) in displayRunInputs" :key="key" class="mb-2">
              <div class="text-xs text-gray-500 mb-1">
                {{ fieldTitle(key, localProperties?.inputFields) }}
              </div>
              <div class="flex items-center gap-1">
                <div
                  class="flex-1 text-xs bg-gray-50 rounded p-2 break-all whitespace-pre-wrap max-h-32 overflow-y-auto"
                >
                  {{
                    typeof val === 'object'
                      ? JSON.stringify(val, null, 2)
                      : String(val ?? '')
                  }}
                </div>
                <FlowFilePreviewButton
                  v-if="isPreviewablePath(val)"
                  :file-path="String(val)"
                />
              </div>
            </div>
          </div>
          <div
            v-if="
              localProperties.runOutputs &&
              Object.keys(localProperties.runOutputs).length
            "
            class="p-3 border-b border-gray-100"
          >
            <div class="text-xs font-medium text-gray-400 mb-2">
              {{ t('workflowEditor.outputData') }}
            </div>
            <div
              v-for="(val, key) in localProperties.runOutputs"
              :key="key"
              class="mb-2"
            >
              <div class="text-xs text-gray-500 mb-1">
                {{ fieldTitle(String(key), localProperties?.outputFields) }}
              </div>
              <div class="flex items-center gap-1">
                <div
                  class="flex-1 text-xs bg-gray-50 rounded p-2 break-all whitespace-pre-wrap max-h-32 overflow-y-auto"
                >
                  {{
                    typeof val === 'object'
                      ? JSON.stringify(val, null, 2)
                      : String(val ?? '')
                  }}
                </div>
                <FlowFilePreviewButton
                  v-if="isPreviewablePath(val)"
                  :file-path="String(val)"
                />
              </div>
            </div>
          </div>
          <div
            v-if="
              localProperties.runData &&
              Object.keys(localProperties.runData).length
            "
            class="p-3 border-b border-gray-100"
          >
            <div class="text-xs font-medium text-gray-400 mb-2">
              {{ t('workflowEditor.runData') }}
            </div>
            <div
              v-for="(val, key) in localProperties.runData"
              :key="key"
              class="mb-2"
            >
              <div class="text-xs text-gray-500 mb-1">{{ key }}</div>
              <div
                class="text-xs bg-gray-50 rounded p-2 break-all whitespace-pre-wrap max-h-40 overflow-y-auto"
              >
                {{
                  Array.isArray(val)
                    ? val.join('\n')
                    : typeof val === 'object'
                      ? JSON.stringify(val, null, 2)
                      : String(val ?? '')
                }}
              </div>
            </div>
          </div>
          <!-- 运行时元数据（meta） -->
          <div
            v-if="
              localProperties.meta && Object.keys(localProperties.meta).length
            "
            class="p-3 border-b border-gray-100"
          >
            <div class="text-xs font-medium text-gray-400 mb-2">Meta</div>
            <div
              v-for="(val, key) in localProperties.meta"
              :key="key"
              class="mb-2"
            >
              <div class="text-xs text-gray-500 mb-1">{{ key }}</div>
              <div
                class="text-xs bg-gray-50 rounded p-2 break-all whitespace-pre-wrap max-h-40 overflow-y-auto"
              >
                {{
                  typeof val === 'object'
                    ? JSON.stringify(val, null, 2)
                    : String(val ?? '')
                }}
              </div>
            </div>
          </div>
          <div
            v-if="
              !Object.keys(displayRunInputs).length &&
              (!localProperties.runOutputs ||
                !Object.keys(localProperties.runOutputs).length) &&
              (!localProperties.runData ||
                !Object.keys(localProperties.runData).length) &&
              (!localProperties.status || localProperties.status === 'idle') &&
              (!localProperties.meta ||
                !Object.keys(localProperties.meta).length)
            "
            class="p-4 text-xs text-gray-400 text-center"
          >
            {{ t('workflowEditor.noRunData') }}
          </div>
        </template>
        <!-- 编辑模式 -->
        <template v-if="showConfig">
          <!-- Input fields（仅在无 configComponent 时显示，避免重复） -->
          <div
            v-if="!configComponent && localProperties.inputFields?.length"
            class="p-3 border-b border-gray-100"
          >
            <div class="text-xs font-medium text-gray-400 mb-2">
              {{ t('workflowEditor.inputFields') }}
            </div>
            <div
              v-for="field in localProperties.inputFields"
              :key="field.name"
              class="mb-2"
            >
              <div class="flex items-center gap-1 text-xs text-gray-500 mb-1">
                <component
                  :is="fieldDataTypeIcon(field)"
                  class="w-3 h-3 text-gray-400"
                  aria-hidden="true"
                />
                <span>{{ field.title || field.name }}</span>
              </div>
              <VariableTextareaInput
                v-if="
                  fieldWidget(field) === 'textarea' ||
                  fieldWidget(field) === 'json' ||
                  fieldWidget(field) === 'jsonEditor'
                "
                :model-value="field.value"
                :placeholder="field.placeholder"
                :node-id="selectedNodeId || undefined"
                @change="(val: string) => updateInputField(field.name, val)"
              />
              <CodeEditor
                v-else-if="fieldWidget(field) === 'codeEditor'"
                :model-value="field.value"
                :language="field.codeLanguage || 'javascript'"
                :placeholder="field.placeholder"
                auto-height
                @update:model-value="
                  (val: string) => updateInputField(field.name, val)
                "
              />
              <MarkdownEditor
                v-else-if="fieldWidget(field) === 'markdownEditor'"
                :model-value="field.value"
                :placeholder="field.placeholder"
                @change="(val: string) => updateInputField(field.name, val)"
              />
              <a-select
                v-else-if="fieldWidget(field) === 'select'"
                :value="field.value"
                class="w-full"
                :options="
                  (field.selectOptions || []).map((item: any) =>
                    typeof item === 'string'
                      ? { label: item, value: item }
                      : item
                  )
                "
                @change="(val: string) => updateInputField(field.name, val)"
              />
              <a-input-number
                v-else-if="fieldDataType(field) === 'number'"
                :value="field.value"
                class="w-full"
                @change="
                  (val: number | null) => updateInputField(field.name, val)
                "
              />
              <div v-else class="flex items-center gap-1">
                <VariableInput
                  :model-value="field.value"
                  :placeholder="field.placeholder"
                  :node-id="selectedNodeId || undefined"
                  class="flex-1"
                  @change="(val: string) => updateInputField(field.name, val)"
                />
                <FlowFilePreviewButton
                  v-if="isPreviewablePath(field.value)"
                  :file-path="field.value"
                />
              </div>
            </div>
          </div>
          <!-- Config component -->
          <div v-if="configComponent" class="border-b border-gray-100">
            <component
              :is="configComponent"
              :node="{ id: selectedNodeId }"
              :properties="localProperties"
              @update:properties="onUpdateProperties"
            />
          </div>
          <!-- Output fields -->
          <div v-if="localProperties.outputFields?.length" class="p-3">
            <div class="text-xs font-medium text-gray-400 mb-2">
              {{ t('workflowEditor.outputVars') }}
            </div>
            <div
              v-for="field in localProperties.outputFields"
              :key="field.name"
              class="flex items-center gap-1 mb-1 text-xs text-gray-600 cursor-pointer hover:text-blue-500"
              @click="copyRef(field.name)"
            >
              <component
                :is="fieldDataTypeIcon(field)"
                class="w-3 h-3 shrink-0"
                aria-hidden="true"
              />
              <code>${ {{ localProperties.title }}.{{ field.name }} }</code>
            </div>
          </div>
        </template>
      </div>
    </div>
  </aside>

  <!-- 智能配置弹窗 -->
  <a-modal
    v-model:open="smartOpen"
    :title="t('workflowEditor.smartConfig')"
    width="var(--modal-width-default)"
    :confirm-loading="smartLoading"
    :ok-text="t('workflowEditor.applyConfig')"
    :cancel-text="t('common.cancel')"
    @ok="handleSmartConfig"
  >
    <div class="py-2">
      <div class="text-sm text-gray-500 mb-2">
        {{ t('workflowEditor.smartConfigDesc') }}
      </div>
      <a-textarea
        v-model:value="smartText"
        :rows="5"
        :placeholder="t('workflowEditor.smartConfigPlaceholder')"
        @keydown.ctrl.enter="handleSmartConfig"
      />
    </div>
  </a-modal>

  <!-- 编辑节点名称弹窗 -->
  <a-modal
    v-model:open="editTitleModalVisible"
    :title="t('workflowEditor.editNodeTitle')"
    width="var(--modal-width-default)"
    :ok-text="t('common.save')"
    :cancel-text="t('common.cancel')"
    @ok="confirmEditTitleModal"
  >
    <div class="py-2">
      <a-input
        v-model:value="editTitleValue"
        :placeholder="localProperties?.title"
        @press-enter="confirmEditTitleModal"
      />
    </div>
  </a-modal>
</template>
