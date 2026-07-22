<script setup lang="ts">
import NodeViewHeader from '../../components/NodeViewHeader.vue'
import NodeViewInputFields from '../../components/NodeViewInputFields.vue'

defineProps<{ node: any; properties: any }>()
</script>
<template>
  <div class="bg-white rounded-lg shadow-sm border border-gray-200 w-[220px]">
    <NodeViewHeader :node="node" :properties="properties" />
    <div class="p-2">
      <NodeViewInputFields :properties="properties" />
    </div>
  </div>
</template>
