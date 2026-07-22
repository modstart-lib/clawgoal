<script setup lang="ts">
import NodeViewHeader from '@/components/workflow/editor/components/NodeViewHeader.vue'
import NodeViewInputFields from '@/components/workflow/editor/components/NodeViewInputFields.vue'
defineProps<{ node: any; properties: any }>()
</script>

<template>
  <div class="bg-white rounded-lg shadow-sm border border-gray-200 w-[260px]">
    <NodeViewHeader :node="node" :properties="properties" />
    <div class="p-2">
      <NodeViewInputFields :properties="properties" />
    </div>
  </div>
</template>
