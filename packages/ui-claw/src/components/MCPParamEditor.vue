<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Braces, List, Type, Hash, CheckCircle, Box } from 'lucide-vue-next'
import CodeEditor from '@/components/CodeEditor.vue'

const { t } = useI18n()

type Mode = 'visual' | 'json'

const props = defineProps<{
  /** JSON Schema object (tool's inputSchema) */
  schema?: Record<string, any>
  /** Current args value */
  modelValue?: Record<string, any>
}>()

const emit = defineEmits<{
  'update:modelValue': [value: Record<string, any>]
}>()

const mode = ref<Mode>('visual')
const jsonStr = ref('{}')
const formValues = ref<Record<string, any>>({})

function initFromValue(val?: Record<string, any>) {
  const obj = val && typeof val === 'object' ? { ...val } : {}
  formValues.value = obj
  jsonStr.value = JSON.stringify(obj, null, 2)
}

watch(
  () => props.modelValue,
  (val) => {
    initFromValue(val)
  },
  { immediate: true, deep: true }
)

function onJsonChange(val: string) {
  jsonStr.value = val
  try {
    const obj = JSON.parse(val)
    formValues.value = { ...obj }
    emit('update:modelValue', obj)
  } catch {
    // emit string when JSON is invalid to allow ongoing editing
    emit('update:modelValue', val as any)
  }
}

function onFormFieldChange(name: string, value: any) {
  formValues.value[name] = value
  const obj = { ...formValues.value }
  jsonStr.value = JSON.stringify(obj, null, 2)
  emit('update:modelValue', obj)
}

function switchToJson() {
  // Before switching, sync jsonStr from current formValues
  jsonStr.value = JSON.stringify({ ...formValues.value }, null, 2)
}

function switchToVisual() {
  // Before switching, try to parse jsonStr back to formValues
  try {
    const obj = JSON.parse(jsonStr.value)
    if (typeof obj === 'object' && obj !== null) {
      formValues.value = { ...obj }
    }
  } catch {
    // keep current formValues if JSON is invalid
  }
}

const schemaProperties = computed<Record<string, any>>(() => {
  return props.schema?.properties || {}
})

const requiredFields = computed<string[]>(() => {
  return Array.isArray(props.schema?.required) ? props.schema.required : []
})

function getFieldType(propSchema: any): string {
  if (propSchema.enum) return 'enum'
  if (propSchema.type === 'array') {
    if (propSchema.items?.enum) return 'enumArray'
    return 'array'
  }
  return propSchema.type || 'string'
}

function getFieldIcon(type: string) {
  if (type === 'object') return Braces
  if (type === 'array' || type === 'enumArray') return List
  if (type === 'string') return Type
  if (type === 'number' || type === 'integer') return Hash
  if (type === 'boolean') return CheckCircle
  return Box
}

watch(mode, (newMode, oldMode) => {
  if (newMode === oldMode) return
  if (newMode === 'json') switchToJson()
  else switchToVisual()
})

function displayType(propSchema: any): string {
  const type = getFieldType(propSchema)
  if (type === 'enum') return `enum(${(propSchema.enum || []).join('|')})`
  if (type === 'enumArray') {
    const items = propSchema.items?.enum || []
    return `enum(${items.join('|')})[]`
  }
  return propSchema.type || 'any'
}
</script>

<template>
  <div class="border border-gray-200 rounded-md overflow-hidden">
    <!-- Header with mode toggle -->
    <div
      class="flex items-center justify-between px-2 py-1 bg-gray-50 border-b border-gray-200"
    >
      <span class="text-xs text-gray-500 font-medium">
        {{ t('workflowEditor.mcpArgs') }}
      </span>
      <a-radio-group v-model:value="mode" size="small">
        <a-radio-button value="visual">
          {{ t('workflowEditor.mcpArgsVisual') }}
        </a-radio-button>
        <a-radio-button value="json">JSON</a-radio-button>
      </a-radio-group>
    </div>

    <!-- JSON mode -->
    <div v-if="mode === 'json'" class="p-1">
      <CodeEditor
        :model-value="jsonStr"
        language="json"
        auto-height
        @update:model-value="onJsonChange"
      />
    </div>

    <!-- Visual mode -->
    <div v-else class="divide-y divide-gray-50">
      <!-- Empty state when no schema -->
      <div
        v-if="Object.keys(schemaProperties).length === 0"
        class="p-3 text-xs text-gray-400 text-center"
      >
        {{ t('workflowEditor.mcpNoSchema') }}
      </div>
      <!-- Schema-driven form fields -->
      <div
        v-for="(propSchema, propName) in schemaProperties"
        :key="propName"
        class="px-2 py-1.5"
      >
        <div class="flex items-center gap-1 text-xs text-gray-500 mb-1">
          <component
            :is="getFieldIcon(getFieldType(propSchema))"
            class="w-3 h-3 shrink-0"
            aria-hidden="true"
          />
          <span class="font-mono">{{ propName }}</span>
          <span v-if="requiredFields.includes(propName)" class="text-red-400"
            >*</span
          >
          <span class="text-gray-300 ml-0.5">{{
            displayType(propSchema)
          }}</span>
        </div>

        <!-- enum: select -->
        <a-select
          v-if="getFieldType(propSchema) === 'enum'"
          :value="formValues[propName] ?? ''"
          class="w-full"
          :placeholder="
            t('workflowEditor.mcpArgPlaceholder', { name: propName })
          "
          @change="(v: any) => onFormFieldChange(propName, v)"
        >
          <a-select-option
            v-for="opt in propSchema.enum"
            :key="opt"
            :value="opt"
          >
            {{ opt }}
          </a-select-option>
        </a-select>

        <!-- enum array: multi-select -->
        <a-select
          v-else-if="getFieldType(propSchema) === 'enumArray'"
          :value="formValues[propName] ?? []"
          mode="multiple"
          class="w-full"
          :placeholder="
            t('workflowEditor.mcpArgPlaceholder', { name: propName })
          "
          @change="(v: any) => onFormFieldChange(propName, v)"
        >
          <a-select-option
            v-for="opt in propSchema.items?.enum || []"
            :key="opt"
            :value="opt"
          >
            {{ opt }}
          </a-select-option>
        </a-select>

        <!-- boolean: switch -->
        <a-switch
          v-else-if="getFieldType(propSchema) === 'boolean'"
          :checked="!!formValues[propName]"
          @change="(v: boolean) => onFormFieldChange(propName, v)"
        />

        <!-- number / integer: input-number -->
        <a-input-number
          v-else-if="
            getFieldType(propSchema) === 'number' ||
            getFieldType(propSchema) === 'integer'
          "
          :value="formValues[propName]"
          class="w-full"
          :placeholder="
            t('workflowEditor.mcpArgPlaceholder', { name: propName })
          "
          @change="(v: number | null) => onFormFieldChange(propName, v ?? 0)"
        />

        <!-- object / array: textarea (JSON) -->
        <a-textarea
          v-else-if="
            getFieldType(propSchema) === 'object' ||
            getFieldType(propSchema) === 'array'
          "
          :value="
            typeof formValues[propName] === 'object'
              ? JSON.stringify(formValues[propName], null, 2)
              : String(formValues[propName] ?? '')
          "
          class="w-full"
          :rows="2"
          :placeholder="
            t('workflowEditor.mcpArgPlaceholder', { name: propName })
          "
          @change="
            (e: any) => {
              const raw = e.target.value
              try {
                onFormFieldChange(propName, JSON.parse(raw))
              } catch {
                onFormFieldChange(propName, raw)
              }
            }
          "
        />

        <!-- string: input -->
        <a-input
          v-else
          :value="String(formValues[propName] ?? '')"
          class="w-full"
          :placeholder="
            t('workflowEditor.mcpArgPlaceholder', { name: propName })
          "
          @change="(e: any) => onFormFieldChange(propName, e.target.value)"
        />
      </div>
    </div>
  </div>
</template>
