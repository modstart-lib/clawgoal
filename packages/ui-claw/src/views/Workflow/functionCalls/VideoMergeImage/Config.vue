<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const position = ref<'start' | 'end'>('start')
const duration = ref(3)
const animation = ref<'none' | 'zoom'>('none')
const zoomPercent = ref(5)

const durationPresets = [
  { label: '1s', value: 1 },
  { label: '2s', value: 2 },
  { label: '3s', value: 3 },
  { label: '5s', value: 5 },
  { label: '10s', value: 10 },
]

watch(
  () => props.properties?.data,
  (d) => {
    position.value = d?.position || 'start'
    duration.value = d?.duration ?? 3
    animation.value = d?.animation || 'none'
    zoomPercent.value = d?.zoomPercent ?? 5
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: {
      position: position.value,
      duration: duration.value,
      animation: animation.value,
      zoomPercent: animation.value === 'zoom' ? zoomPercent.value : undefined,
    },
  })
}

function applyDurationPreset(value: number) {
  duration.value = value
  sync()
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoMergeImage.position') }}
    </div>
    <a-radio-group v-model:value="position" @change="sync">
      <a-radio value="start">{{
        $t('workflowNode.videoMergeImage.positionStart')
      }}</a-radio>
      <a-radio value="end">{{
        $t('workflowNode.videoMergeImage.positionEnd')
      }}</a-radio>
    </a-radio-group>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoMergeImage.durationSeconds') }}
    </div>
    <div class="flex items-center gap-2">
      <a-input-number
        v-model:value="duration"
        :min="0.5"
        :max="60"
        :step="0.5"
        class="w-24"
        @change="sync"
      />
    </div>
    <div class="flex gap-1 flex-wrap">
      <a-button
        v-for="preset in durationPresets"
        :key="preset.value"
        size="small"
        :type="duration === preset.value ? 'primary' : 'default'"
        @click="applyDurationPreset(preset.value)"
        >{{ preset.label }}</a-button
      >
    </div>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoMergeImage.animation') }}
    </div>
    <a-radio-group v-model:value="animation" @change="sync">
      <a-radio value="none">{{
        $t('workflowNode.videoMergeImage.animationNone')
      }}</a-radio>
      <a-radio value="zoom">{{
        $t('workflowNode.videoMergeImage.animationZoom')
      }}</a-radio>
    </a-radio-group>

    <template v-if="animation === 'zoom'">
      <div class="text-xs text-gray-500 mt-1">
        {{ $t('workflowNode.videoMergeImage.zoomPercent') }}
      </div>
      <a-input-number
        v-model:value="zoomPercent"
        :min="1"
        :max="100"
        :step="1"
        class="w-full"
        @change="sync"
      />
    </template>
  </div>
</template>
