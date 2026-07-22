<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const borderColor = ref('#FF0000')
const borderWidth = ref(4)
const borderOpacity = ref(1)

watch(
  () => props.properties?.data,
  (d) => {
    borderColor.value = d?.borderColor || '#FF0000'
    borderWidth.value = d?.borderWidth ?? 4
    borderOpacity.value = d?.borderOpacity ?? 1
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: {
      borderColor: borderColor.value,
      borderWidth: borderWidth.value,
      borderOpacity: borderOpacity.value,
    },
  })
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoMark.borderColor') }}
    </div>
    <div class="flex items-center gap-2">
      <input
        v-model="borderColor"
        type="color"
        class="h-8 w-16 cursor-pointer rounded border border-gray-200"
        @input="sync"
      />
      <a-input
        v-model:value="borderColor"
        placeholder="#FF0000"
        class="w-28"
        @change="sync"
      />
    </div>

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoMark.borderWidth') }}
    </div>
    <a-input-number
      v-model:value="borderWidth"
      :min="1"
      :max="100"
      :step="1"
      class="w-full"
      @change="sync"
    />

    <div class="text-xs text-gray-500 mt-1">
      {{ $t('workflowNode.videoMark.opacity') }}
    </div>
    <div class="flex items-center gap-2">
      <a-slider
        v-model:value="borderOpacity"
        :min="0"
        :max="1"
        :step="0.01"
        class="flex-1"
        @change="sync"
      />
      <span class="text-xs w-10 text-right"
        >{{ (borderOpacity * 100).toFixed(0) }}%</span
      >
    </div>
  </div>
</template>
