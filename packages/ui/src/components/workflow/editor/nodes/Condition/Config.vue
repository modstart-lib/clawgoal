<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Plus, Trash2 } from 'lucide-vue-next'
import VariableInput from '../../components/VariableInput.vue'
import CodeEditor from '@/components/CodeEditor.vue'

const { t } = useI18n()

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

interface Condition {
  id: string
  label: string
  type: 'simple' | 'code'
  value1: string
  operator: string
  value2: string
  code: string
}

const conditions = ref<Condition[]>([])

const operators = computed(() => [
  { label: t('workflowEditor.conditionOpEq'), value: '==' },
  { label: t('workflowEditor.conditionOpNe'), value: '!=' },
  { label: t('workflowEditor.conditionOpGt'), value: '>' },
  { label: t('workflowEditor.conditionOpLt'), value: '<' },
  { label: t('workflowEditor.conditionOpGte'), value: '>=' },
  { label: t('workflowEditor.conditionOpLte'), value: '<=' },
  { label: t('workflowEditor.conditionOpContains'), value: 'contains' },
  { label: t('workflowEditor.conditionOpNotContains'), value: 'not_contains' },
  { label: t('workflowEditor.conditionOpStartsWith'), value: 'starts_with' },
  { label: t('workflowEditor.conditionOpEndsWith'), value: 'ends_with' },
])

function makeCondition(idx: number): Condition {
  return {
    id: `cond_${Date.now()}_${idx}`,
    label: `${t('workflowEditor.conditionCondition')} ${idx + 1}`,
    type: 'simple',
    value1: '',
    operator: '==',
    value2: '',
    code: 'return false',
  }
}

watch(
  () => props.properties?.data,
  (d) => {
    if (
      d?.conditions &&
      Array.isArray(d.conditions) &&
      d.conditions.length > 0
    ) {
      conditions.value = d.conditions
    } else if (!conditions.value.length) {
      conditions.value = [makeCondition(0), makeCondition(1)]
    }
  },
  { immediate: true }
)

function sync() {
  const conds = conditions.value
  emit('update:properties', {
    data: { conditions: conds },
    outputs: [
      ...conds.map((c) => ({ id: c.id, type: 'output', label: c.label })),
      {
        id: 'else',
        type: 'output',
        label: t('workflowEditor.conditionElseLabel'),
      },
    ],
  })
}

function addCondition() {
  conditions.value.push(makeCondition(conditions.value.length))
  sync()
}

function removeCondition(idx: number) {
  if (conditions.value.length <= 1) return
  conditions.value.splice(idx, 1)
  sync()
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div
      v-for="(cond, idx) in conditions"
      :key="cond.id"
      class="border border-gray-200 rounded p-2 space-y-1.5"
    >
      <div class="flex items-center gap-1.5">
        <a-input v-model:value="cond.label" class="flex-1" @change="sync" />
        <a-radio-group v-model:value="cond.type" @change="sync">
          <a-radio-button value="simple">{{
            t('workflowEditor.conditionSimple')
          }}</a-radio-button>
          <a-radio-button value="code">{{
            t('workflowEditor.conditionCode')
          }}</a-radio-button>
        </a-radio-group>
        <a-button
          class="inline-flex items-center"
          danger
          :disabled="conditions.length <= 1"
          @click="removeCondition(idx)"
        >
          <Trash2 class="w-4 h-4" aria-hidden="true" />
        </a-button>
      </div>
      <template v-if="cond.type === 'simple'">
        <VariableInput
          v-model="cond.value1"
          :node-id="props.node?.id"
          :placeholder="$t('workflowEditor.conditionValue1')"
          @change="sync"
        />
        <a-select v-model:value="cond.operator" class="w-full" @change="sync">
          <a-select-option
            v-for="op in operators"
            :key="op.value"
            :value="op.value"
            >{{ op.label }}</a-select-option
          >
        </a-select>
        <VariableInput
          v-model="cond.value2"
          :node-id="props.node?.id"
          :placeholder="$t('workflowEditor.conditionValue2')"
          @change="sync"
        />
      </template>
      <template v-else>
        <CodeEditor
          v-model:value="cond.code"
          language="javascript"
          placeholder="return false"
          auto-height
          @update:model-value="sync"
        />
      </template>
    </div>
    <div
      class="border border-dashed border-gray-300 rounded p-1.5 text-xs text-gray-400 text-center"
    >
      {{ t('workflowEditor.conditionElse') }}
    </div>
    <a-button class="w-full" @click="addCondition">
      <div class="inline-flex items-center gap-1">
        <Plus class="w-4 h-4" aria-hidden="true" />{{
          t('workflowEditor.conditionAddCondition')
        }}
      </div>
    </a-button>
  </div>
</template>
