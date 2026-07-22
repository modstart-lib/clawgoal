<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Plus, Trash2 } from 'lucide-vue-next'
import VariableTextareaInput from '@/components/workflow/editor/components/VariableTextareaInput.vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

type OutputType = 'text' | 'image' | 'file'
interface OutputItem {
  type: OutputType
  value: string
}

const { t } = useI18n()
const outputs = ref<OutputItem[]>([])

const typeOptions = [
  { label: t('workflowEditor.chatOutputText'), value: 'text' },
  { label: t('workflowEditor.chatOutputImage'), value: 'image' },
  { label: t('workflowEditor.chatOutputFile'), value: 'file' },
]

function normalizeOutputs(val: any): OutputItem[] {
  if (Array.isArray(val?.outputs)) {
    return val.outputs.map((item: any) => ({
      type: (item?.type || 'text') as OutputType,
      value: String(item?.value ?? ''),
    }))
  }
  return [{ type: 'text', value: '' }]
}

watch(
  () => props.properties?.data,
  (val) => {
    outputs.value = normalizeOutputs(val)
  },
  { immediate: true }
)

function addOutput() {
  outputs.value.push({ type: 'text', value: '' })
  sync()
}

function removeOutput(index: number) {
  outputs.value.splice(index, 1)
  if (outputs.value.length === 0)
    outputs.value.push({ type: 'text', value: '' })
  sync()
}

function placeholder(type: OutputType) {
  if (type === 'image') return t('workflowEditor.chatOutputImagePlaceholder')
  if (type === 'file') return t('workflowEditor.chatOutputFilePlaceholder')
  return t('workflowEditor.chatOutputTextPlaceholder')
}

function sync() {
  emit('update:properties', {
    data: { outputs: outputs.value.map((item) => ({ ...item })) },
  })
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div
      v-for="(item, index) in outputs"
      :key="index"
      class="border border-gray-100 rounded-md p-2 space-y-2"
    >
      <div class="flex items-center gap-2">
        <a-select
          v-model:value="item.type"
          class="w-24"
          :options="typeOptions"
          @change="sync"
        />
        <a-button
          danger
          class="inline-flex items-center"
          @click="removeOutput(index)"
        >
          <Trash2 class="w-4 h-4" aria-hidden="true" />
        </a-button>
      </div>
      <VariableTextareaInput
        :model-value="item.value"
        :node-id="props.node?.id"
        :placeholder="placeholder(item.type)"
        :rows="item.type === 'text' ? 4 : 2"
        @change="
          (val: string) => {
            item.value = val
            sync()
          }
        "
      />
    </div>
    <a-button class="w-full" @click="addOutput">
      <div class="inline-flex items-center gap-1">
        <Plus class="w-4 h-4" aria-hidden="true" />
        {{ t('common.add') }}
      </div>
    </a-button>
  </div>
</template>
