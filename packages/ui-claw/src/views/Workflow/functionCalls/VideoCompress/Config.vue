<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const codec = ref('libx264')
const resolution = ref('1920x1080')
const compressionLevel = ref(50)

const codecOptions = [
  { label: 'H.264', value: 'libx264' },
  { label: 'H.265', value: 'libx265' },
]

const resolutionOptions = [
  { label: '1920×1080 (16:9)', value: '1920x1080' },
  { label: '1280×720 (16:9)', value: '1280x720' },
  { label: '1080×1920 (9:16)', value: '1080x1920' },
  { label: '720×1280 (9:16)', value: '720x1280' },
]

watch(
  () => props.properties?.data,
  (d) => {
    codec.value = d?.codec || 'libx264'
    resolution.value = d?.resolution || '1920x1080'
    compressionLevel.value = d?.compressionLevel ?? 50
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: {
      codec: codec.value,
      resolution: resolution.value,
      compressionLevel: compressionLevel.value,
    },
  })
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoCompress.codec') }}
    </div>
    <a-select v-model:value="codec" class="w-full" @change="sync">
      <a-select-option
        v-for="opt in codecOptions"
        :key="opt.value"
        :value="opt.value"
        >{{ opt.label }}</a-select-option
      >
    </a-select>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoCompress.resolution') }}
    </div>
    <a-select v-model:value="resolution" class="w-full" @change="sync">
      <a-select-option
        v-for="opt in resolutionOptions"
        :key="opt.value"
        :value="opt.value"
        >{{ opt.label }}</a-select-option
      >
    </a-select>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoCompress.compression') }}
    </div>
    <div class="flex items-center gap-2">
      <a-slider
        v-model:value="compressionLevel"
        :min="0"
        :max="100"
        :step="1"
        class="flex-1"
        @change="sync"
      />
      <span class="text-xs w-10 text-right">{{ compressionLevel }}%</span>
    </div>
  </div>
</template>
