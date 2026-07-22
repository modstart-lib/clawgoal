<script setup lang="ts">
import type { RoleParamDef } from '@/types'

type ParamDef = Omit<RoleParamDef, 'type'> & {
  type?: 'text' | 'select' | 'textarea' | 'boolean'
  dataType?: 'string' | 'object' | 'array'
  widget?:
    | 'input'
    | 'textarea'
    | 'select'
    | 'multiSelect'
    | 'jsonEditor'
    | 'filePicker'
    | 'fileListPicker'
  options?: string[]
  defaultValue?: unknown
}

/**
 * 角色参数表单组件，在创建和设置两处复用。
 * - modelValue: 当前各字段的值 Record<string, string>
 * - defs: 来自角色配置的字段定义列表
 */
const props = defineProps<{
  modelValue: Record<string, unknown>
  defs: ParamDef[]
}>()

const emit = defineEmits<{
  'update:modelValue': [val: Record<string, unknown>]
}>()

function update(name: string, value: unknown) {
  emit('update:modelValue', { ...props.modelValue, [name]: value })
}

function getSelectOptions(def: ParamDef): { label: string; value: string }[] {
  if (Array.isArray(def.options)) {
    return def.options.map((v) => ({ label: String(v), value: String(v) }))
  }
  if (!def.option) return []
  return def.option
    .split(',')
    .map((v) => ({ label: v.trim(), value: v.trim() }))
}

function getTextValue(name: string): string {
  const value = props.modelValue[name]
  return value == null ? '' : String(value)
}

function getValue(name: string): unknown {
  return props.modelValue[name]
}

function getBooleanValue(name: string): boolean {
  return Boolean(props.modelValue[name])
}

function getWidget(def: ParamDef) {
  if (def.widget) return def.widget
  if (def.type === 'text') return 'input'
  if (def.type === 'boolean') return 'select'
  return def.type || 'input'
}

function getJsonValue(name: string): string {
  const value = props.modelValue[name]
  if (value === undefined || value === '') return ''
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

function updateJson(name: string, value: string) {
  if (!value.trim()) {
    update(name, {})
    return
  }
  try {
    update(name, JSON.parse(value))
  } catch {
    update(name, value)
  }
}
</script>

<template>
  <div v-if="defs.length > 0" class="space-y-3">
    <div v-for="def in defs" :key="def.name">
      <p class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
        {{ def.title }}
        <span v-if="def.required" class="text-red-500 ml-0.5">*</span>
      </p>
      <p
        v-if="def.description"
        class="text-xs text-gray-500 dark:text-gray-400 mb-1"
      >
        {{ def.description }}
      </p>
      <a-textarea
        v-if="getWidget(def) === 'textarea'"
        :value="getTextValue(def.name)"
        :placeholder="String(def.defaultValue ?? '')"
        :auto-size="{ minRows: 3, maxRows: 8 }"
        @update:value="update(def.name, $event)"
      />
      <a-textarea
        v-else-if="getWidget(def) === 'jsonEditor'"
        :value="getJsonValue(def.name)"
        :placeholder="String(def.defaultValue ?? '')"
        :auto-size="{ minRows: 4, maxRows: 10 }"
        @update:value="updateJson(def.name, $event)"
      />
      <div v-else-if="def.type === 'boolean'" class="flex items-center h-8">
        <a-switch
          :checked="getBooleanValue(def.name)"
          @update:checked="update(def.name, $event)"
        />
      </div>
      <a-select
        v-else-if="
          getWidget(def) === 'select' || getWidget(def) === 'multiSelect'
        "
        :value="getValue(def.name)"
        :mode="getWidget(def) === 'multiSelect' ? 'multiple' : undefined"
        :options="getSelectOptions(def)"
        class="w-full"
        :placeholder="String(def.defaultValue ?? '')"
        @update:value="update(def.name, $event)"
      />
      <a-input
        v-else
        :value="getTextValue(def.name)"
        :placeholder="String(def.defaultValue ?? '')"
        @update:value="update(def.name, $event)"
      />
    </div>
  </div>
</template>
