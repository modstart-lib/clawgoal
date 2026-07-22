<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Wand2 } from 'lucide-vue-next'
import { message } from 'ant-design-vue'
import CodeEditor from '@/components/CodeEditor.vue'
import { formatJavaScript } from './format'

const { t } = useI18n()

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const code = ref('')
watch(
  () => props.properties?.data?.code,
  (v) => {
    code.value = v || ''
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', { data: { code: code.value } })
}

function handleFormat() {
  const formatted = formatJavaScript(code.value)
  if (formatted !== code.value) {
    code.value = formatted
    sync()
    message.success(t('workflowEditor.jsFormatted'))
  }
}
</script>

<template>
  <div class="p-2">
    <div class="flex items-center justify-between mb-1">
      <div class="text-xs text-gray-500">
        {{ t('workflowEditor.jsInputHint') }}
      </div>
      <a-tooltip :title="t('workflowEditor.jsFormatTooltip')">
        <a-button
          type="text"
          class="inline-flex items-center justify-center !px-1.5 !text-blue-500 hover:!bg-blue-50"
          @click="handleFormat"
        >
          <div class="inline-flex items-center gap-1">
            <Wand2 class="w-4 h-4" aria-hidden="true" />
            <span class="text-xs">{{ t('workflowEditor.jsFormat') }}</span>
          </div>
        </a-button>
      </a-tooltip>
    </div>
    <CodeEditor
      v-model="code"
      language="javascript"
      :placeholder="t('workflowEditor.jsPlaceholder')"
      auto-height
      @update:model-value="sync"
    />
  </div>
</template>
