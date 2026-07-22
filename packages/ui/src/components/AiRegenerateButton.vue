<template>
  <Sparkles
    class="w-4 h-4 cursor-pointer shrink-0 transition-all"
    :class="
      loading
        ? 'text-primary ai-breathing'
        : 'text-gray-400 hover:text-blue-500'
    "
    @click="$emit('click', $event)"
  />
</template>

<script setup lang="ts">
import Sparkles from '~icons/lucide/sparkles'

defineProps<{
  loading?: boolean
}>()

defineEmits<{
  click: [e: MouseEvent]
}>()
</script>

<style scoped>
.ai-breathing {
  animation: ai-breathe 1.8s ease-in-out infinite;
}

@keyframes ai-breathe {
  0%,
  100% {
    opacity: 0.5;
  }
  50% {
    opacity: 1;
  }
}
</style>
