<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import CronInput from '@/components/CronInput.vue'
import EventSelectModal from './EventSelectModal.vue'

const { t } = useI18n()

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const triggerMode = ref<string>('manual')
const cronExpression = ref<string>('')
const eventName = ref<string>('')
const showEventModal = ref(false)
const inputFields = ref<any[]>([])

function cloneFields(value: any[] = []) {
  return value.map((field) => ({
    ...field,
    selectOptions: Array.isArray(field.selectOptions)
      ? field.selectOptions.map((option: any) =>
          typeof option === 'object' ? { ...option } : option
        )
      : field.selectOptions,
  }))
}

watch(
  () => props.properties,
  (p) => {
    inputFields.value = cloneFields(p?.inputFields || [])
    // Load trigger config from properties.data
    const data = p?.data || {}
    triggerMode.value = data.triggerConfig?.mode || 'manual'
    cronExpression.value = data.triggerConfig?.cronExpression || ''
    eventName.value = data.triggerConfig?.eventName || ''
  },
  { immediate: true }
)

function addField() {
  inputFields.value.push({
    name: `${t('workflowEditor.startFieldPrefix')}${inputFields.value.length + 1}`,
    dataType: 'string',
    widget: 'input',
    value: '',
    placeholder: '',
  })
  sync()
}
function removeField(i: number) {
  inputFields.value.splice(i, 1)
  sync()
}
function sync() {
  emit('update:properties', {
    inputFields: cloneFields(inputFields.value),
    outputFields: cloneFields(inputFields.value),
    data: {
      ...(props.properties?.data || {}),
      triggerConfig: {
        mode: triggerMode.value,
        cronExpression:
          triggerMode.value === 'scheduled'
            ? cronExpression.value.trim()
            : undefined,
        eventName: triggerMode.value === 'event' ? eventName.value : undefined,
      },
    },
  })
}

function onEventSelected(name: string) {
  eventName.value = name
  showEventModal.value = false
  sync()
}
</script>

<template>
  <div class="p-2 space-y-3">
    <!-- Trigger Mode -->
    <div>
      <div class="text-xs text-gray-500 mb-2">
        {{ t('workflowEditor.triggerMode') }}
      </div>
      <a-radio-group v-model:value="triggerMode" @change="sync">
        <a-radio value="manual" class="text-xs">
          {{ t('workflowEditor.triggerManual') }}
        </a-radio>
        <a-radio value="scheduled" class="text-xs">
          {{ t('workflowEditor.triggerScheduled') }}
        </a-radio>
        <a-radio value="event" class="text-xs">
          {{ t('workflowEditor.triggerEvent') }}
        </a-radio>
      </a-radio-group>
    </div>

    <!-- Scheduled config -->
    <div v-if="triggerMode === 'scheduled'">
      <div class="text-xs text-gray-500 mb-1">
        {{ t('workflowEditor.cronExpression') }}
      </div>
      <CronInput v-model:value="cronExpression" />
    </div>

    <!-- Event config -->
    <div v-if="triggerMode === 'event'">
      <div class="text-xs text-gray-500 mb-1">
        {{ t('workflowEditor.eventType') }}
      </div>
      <div class="flex items-center gap-1">
        <a-input
          v-model:value="eventName"
          :placeholder="t('workflowEditor.eventNamePlaceholder')"
          class="flex-1"
          @change="sync"
        />
        <a-button @click="showEventModal = true">
          <div class="inline-flex items-center gap-1">
            {{ t('workflowEditor.eventSelectBtn') }}
          </div>
        </a-button>
      </div>
    </div>

    <!-- Divider -->
    <div class="border-t border-gray-100" />

    <!-- Input Fields -->
    <div>
      <div class="text-xs text-gray-500 mb-1">
        {{ t('workflowEditor.startInputFields') }}
      </div>
      <div
        v-for="(field, i) in inputFields"
        :key="i"
        class="flex items-center gap-1 mb-1"
      >
        <a-input
          v-model:value="field.name"
          :placeholder="t('workflowEditor.startFieldName')"
          class="w-24"
          @change="sync"
        />
        <a-input
          v-model:value="field.value"
          :placeholder="t('workflowEditor.startDefaultValue')"
          class="flex-1"
          @change="sync"
        />
        <a-button
          danger
          class="inline-flex items-center"
          @click="removeField(i)"
        >
          <span>×</span>
        </a-button>
      </div>
      <div
        v-if="inputFields.length === 0"
        class="text-xs text-gray-400 py-2 text-center"
      >
        {{ t('workflowEditor.startNoFields') }}
      </div>
      <a-button class="mt-1 w-full" @click="addField">{{
        t('workflowEditor.startAddField')
      }}</a-button>
    </div>
  </div>

  <!-- Event Selection Modal -->
  <EventSelectModal
    v-if="showEventModal"
    :visible="showEventModal"
    @close="showEventModal = false"
    @select="onEventSelected"
  />
</template>
