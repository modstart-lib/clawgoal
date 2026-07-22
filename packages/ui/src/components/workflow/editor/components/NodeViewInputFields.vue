<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import {
  FileText,
  Braces,
  CheckSquare,
  File,
  Files,
  ListChecks,
  TextCursorInput,
} from 'lucide-vue-next'

const { t } = useI18n()

defineProps<{
  properties: any
  emptyText?: string
}>()

function fieldValue(field: any) {
  const value = field.value != null ? field.value : (field.defaultValue ?? '')
  if (Array.isArray(value)) return value.join(', ')
  if (value && typeof value === 'object')
    return String(value.label ?? value.value ?? '')
  return String(value ?? '')
}

function fieldIcon(field: any) {
  const widget = field?.widget
  switch (widget) {
    case 'textarea':
      return FileText
    case 'select':
      return ListChecks
    case 'multiSelect':
      return CheckSquare
    case 'json':
    case 'jsonEditor':
      return field?.dataType === 'array' ? ListChecks : Braces
    case 'file':
    case 'filePicker':
      return File
    case 'files':
    case 'fileListPicker':
      return Files
    default:
      return TextCursorInput
  }
}
</script>

<template>
  <div v-if="properties?.inputFields?.length > 0" class="space-y-1 min-w-0">
    <div
      v-for="field in properties.inputFields"
      :key="field.name"
      class="flex flex-nowrap min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs leading-5 hover:bg-gray-50"
      :title="`${field.title || field.name}: ${fieldValue(field)}`"
    >
      <component
        :is="fieldIcon(field)"
        class="h-3.5 w-3.5 shrink-0 text-gray-400"
        aria-hidden="true"
      />
      <span class="max-w-[76px] shrink-0 truncate text-gray-500">
        {{ field.title || field.name }}:
      </span>
      <span class="min-w-0 flex-1 truncate text-gray-700">
        {{ fieldValue(field) || '-' }}
      </span>
    </div>
  </div>
  <div v-else class="text-xs text-gray-400">
    {{ emptyText || t('workflowEditor.noParams') }}
  </div>
</template>
