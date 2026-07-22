<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const transitionEffect = ref('none')
const transitionDuration = ref(500)

const transitionOptions = [
  { label: 'workflowNode.videoMerge.transitionNone', value: 'none' },
  { label: 'workflowNode.videoMerge.transitionFade', value: 'fade' },
  { label: 'workflowNode.videoMerge.transitionWipeLeft', value: 'wipeleft' },
  { label: 'workflowNode.videoMerge.transitionWipeRight', value: 'wiperight' },
  { label: 'workflowNode.videoMerge.transitionSlideLeft', value: 'slideleft' },
  {
    label: 'workflowNode.videoMerge.transitionSlideRight',
    value: 'slideright',
  },
  { label: 'workflowNode.videoMerge.transitionDissolve', value: 'dissolve' },
]

watch(
  () => props.properties?.data,
  (d) => {
    transitionEffect.value = d?.transitionEffect || 'none'
    transitionDuration.value = d?.transitionDuration ?? 500
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: {
      transitionEffect: transitionEffect.value,
      transitionDuration: transitionDuration.value,
    },
  })
}
</script>

<template>
  <div class="p-2 space-y-2">
    <div class="text-xs text-gray-500">
      {{ $t('workflowNode.videoMerge.transitionEffect') }}
    </div>
    <a-select v-model:value="transitionEffect" class="w-full" @change="sync">
      <a-select-option
        v-for="opt in transitionOptions"
        :key="opt.value"
        :value="opt.value"
        >{{ $t(opt.label) }}</a-select-option
      >
    </a-select>

    <template v-if="transitionEffect && transitionEffect !== 'none'">
      <div class="text-xs text-gray-500 mt-1">
        {{ $t('workflowNode.videoMerge.durationMs') }}
      </div>
      <a-input-number
        v-model:value="transitionDuration"
        :min="100"
        :max="5000"
        :step="100"
        class="w-full"
        @change="sync"
      />
    </template>
  </div>
</template>
