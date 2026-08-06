<template>
  <div class="flex items-center gap-1.5 py-0.5">
    <span class="inline-flex h-5 w-5 shrink-0 items-center justify-center">
      <FileCode class="w-4 h-4 text-slate-400" aria-hidden="true" />
    </span>
    <span
      class="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer hover:underline transition-colors"
      @click="$emit('click')"
      >{{ preview.name }}</span
    >
  </div>
</template>

<script setup lang="ts">
import FileCode from '~icons/lucide/file-code'
import type { FilePreview } from '../types'

defineProps<{
  preview: FilePreview
}>()

defineEmits<{
  (e: 'click'): void
}>()
</script>
