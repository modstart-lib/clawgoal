<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const bgColor = ref('#000000')
const outputWidth = ref(1920)
const outputHeight = ref(1080)
const videoX = ref(0)
const videoY = ref(0)
const videoWidth = ref(1920)
const videoHeight = ref(1080)

const sizePresets = [
  { label: '1080P (1920×1080)', width: 1920, height: 1080 },
  { label: '1080P竖屏 (1080×1920)', width: 1080, height: 1920 },
  { label: '720P (1280×720)', width: 1280, height: 720 },
  { label: '4K (3840×2160)', width: 3840, height: 2160 },
  { label: '方形 (1080×1080)', width: 1080, height: 1080 },
]

watch(
  () => props.properties?.data,
  (d) => {
    bgColor.value = d?.bgColor || '#000000'
    outputWidth.value = d?.outputWidth ?? 1920
    outputHeight.value = d?.outputHeight ?? 1080
    videoX.value = d?.videoX ?? 0
    videoY.value = d?.videoY ?? 0
    videoWidth.value = d?.videoWidth ?? outputWidth.value
    videoHeight.value = d?.videoHeight ?? outputHeight.value
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: {
      bgColor: bgColor.value,
      outputWidth: outputWidth.value,
      outputHeight: outputHeight.value,
      videoX: videoX.value,
      videoY: videoY.value,
      videoWidth: videoWidth.value,
      videoHeight: videoHeight.value,
    },
  })
}

function applyPreset(preset: { label: string; width: number; height: number }) {
  outputWidth.value = preset.width
  outputHeight.value = preset.height
  sync()
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoBackground.bgColor') }}
    </div>
    <div class="flex items-center gap-2">
      <input
        v-model="bgColor"
        type="color"
        class="h-8 w-16 cursor-pointer rounded border border-gray-200"
        @input="sync"
      />
      <a-input
        v-model:value="bgColor"
        placeholder="#000000"
        class="w-28"
        @change="sync"
      />
    </div>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoBackground.outputSize') }}
    </div>
    <div class="flex gap-1 flex-wrap">
      <a-button
        v-for="preset in sizePresets"
        :key="preset.label"
        size="small"
        :type="
          outputWidth === preset.width && outputHeight === preset.height
            ? 'primary'
            : 'default'
        "
        @click="applyPreset(preset)"
        >{{ preset.label }}</a-button
      >
    </div>

    <div class="flex items-center gap-2">
      <div>
        <div class="text-xs text-gray-500">
          {{ $t('workflowNode.videoBackground.outputWidth') }}
        </div>
        <a-input-number
          v-model:value="outputWidth"
          :min="1"
          :step="2"
          class="w-24"
          @change="sync"
        />
      </div>
      <div>
        <div class="text-xs text-gray-500">
          {{ $t('workflowNode.videoBackground.outputHeight') }}
        </div>
        <a-input-number
          v-model:value="outputHeight"
          :min="1"
          :step="2"
          class="w-24"
          @change="sync"
        />
      </div>
    </div>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoBackground.videoPosition') }}
    </div>
    <div class="flex items-center gap-2">
      <div>
        <div class="text-xs text-gray-400">
          {{ $t('workflowNode.videoBackground.xLabel') }}
        </div>
        <a-input-number
          v-model:value="videoX"
          :min="0"
          class="w-20"
          @change="sync"
        />
      </div>
      <div>
        <div class="text-xs text-gray-400">
          {{ $t('workflowNode.videoBackground.yLabel') }}
        </div>
        <a-input-number
          v-model:value="videoY"
          :min="0"
          class="w-20"
          @change="sync"
        />
      </div>
    </div>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoBackground.videoSize') }}
    </div>
    <div class="flex items-center gap-2">
      <div>
        <div class="text-xs text-gray-400">
          {{ $t('workflowNode.videoBackground.widthLabel') }}
        </div>
        <a-input-number
          v-model:value="videoWidth"
          :min="1"
          class="w-20"
          @change="sync"
        />
      </div>
      <div>
        <div class="text-xs text-gray-400">
          {{ $t('workflowNode.videoBackground.heightLabel') }}
        </div>
        <a-input-number
          v-model:value="videoHeight"
          :min="1"
          class="w-20"
          @change="sync"
        />
      </div>
    </div>
  </div>
</template>
