<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const targetWidth = ref(1920)
const targetHeight = ref(1080)
const fillMode = ref<'blur' | 'black' | 'crop' | 'stretch'>('black')

const sizePresets = [
  { label: '4K (3840×2160)', width: 3840, height: 2160 },
  { label: '4K竖屏 (2160×3840)', width: 2160, height: 3840 },
  { label: '1440P (2560×1440)', width: 2560, height: 1440 },
  { label: '1080P (1920×1080)', width: 1920, height: 1080 },
  { label: '1080P竖屏 (1080×1920)', width: 1080, height: 1920 },
  { label: '720P (1280×720)', width: 1280, height: 720 },
  { label: '720P竖屏 (720×1280)', width: 720, height: 1280 },
  { label: '方形1080 (1080×1080)', width: 1080, height: 1080 },
]

const fillModeOptions = [
  { label: 'workflowNode.videoSizeConvert.fillBlack', value: 'black' },
  { label: 'workflowNode.videoSizeConvert.fillBlur', value: 'blur' },
  { label: 'workflowNode.videoSizeConvert.fillCrop', value: 'crop' },
  { label: 'workflowNode.videoSizeConvert.fillStretch', value: 'stretch' },
]

watch(
  () => props.properties?.data,
  (d) => {
    targetWidth.value = d?.targetWidth ?? 1920
    targetHeight.value = d?.targetHeight ?? 1080
    fillMode.value = d?.fillMode || 'black'
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: {
      targetWidth: targetWidth.value,
      targetHeight: targetHeight.value,
      fillMode: fillMode.value,
    },
  })
}

function applyPreset(preset: { label: string; width: number; height: number }) {
  targetWidth.value = preset.width
  targetHeight.value = preset.height
  sync()
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoSizeConvert.size') }}
    </div>
    <div class="flex gap-1 flex-wrap">
      <a-button
        v-for="preset in sizePresets"
        :key="preset.label"
        size="small"
        :type="
          targetWidth === preset.width && targetHeight === preset.height
            ? 'primary'
            : 'default'
        "
        @click="applyPreset(preset)"
        >{{ preset.label }}</a-button
      >
    </div>

    <div class="flex items-center gap-2 mt-1">
      <div>
        <div class="text-xs text-gray-500">
          {{ $t('workflowNode.videoSizeConvert.targetWidth') }}
        </div>
        <a-input-number
          v-model:value="targetWidth"
          :min="1"
          :step="2"
          class="w-24"
          @change="sync"
        />
      </div>
      <div>
        <div class="text-xs text-gray-500">
          {{ $t('workflowNode.videoSizeConvert.targetHeight') }}
        </div>
        <a-input-number
          v-model:value="targetHeight"
          :min="1"
          :step="2"
          class="w-24"
          @change="sync"
        />
      </div>
    </div>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoSizeConvert.fillMode') }}
    </div>
    <a-select v-model:value="fillMode" class="w-full" @change="sync">
      <a-select-option
        v-for="opt in fillModeOptions"
        :key="opt.value"
        :value="opt.value"
        >{{ $t(opt.label) }}</a-select-option
      >
    </a-select>
  </div>
</template>
