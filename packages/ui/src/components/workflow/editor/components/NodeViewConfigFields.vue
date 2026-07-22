<script setup lang="ts">
defineProps<{
  items: { label: string; value: string | number }[]
}>()
</script>

<template>
  <div
    v-if="items.length > 0"
    class="border-t border-gray-100 px-2 py-1 space-y-0.5"
  >
    <div
      v-for="item in items"
      :key="item.label"
      class="text-xs flex items-center gap-1 min-w-0 leading-5"
      :title="`${item.label}: ${item.value}`"
    >
      <span class="text-gray-400 shrink-0 max-w-[72px] truncate"
        >{{ item.label }}:</span
      >
      <span class="text-gray-600 truncate min-w-0 flex-1">{{
        item.value
      }}</span>
    </div>
  </div>
</template>
