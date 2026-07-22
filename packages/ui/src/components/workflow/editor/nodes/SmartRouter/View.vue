<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import NodeViewHeader from '../../components/NodeViewHeader.vue'
import NodeInfoTag from '../../components/NodeInfoTag.vue'

const { t } = useI18n()
const props = defineProps<{ node: any; properties: any }>()

const branches = computed(() => {
  const bs = props.properties?.data?.branches
  if (bs && Array.isArray(bs) && bs.length > 0) {
    return [
      ...bs.map((b: any) => ({ id: b.id, label: b.name })),
      { id: 'default', label: t('workflowEditor.routerDefault') },
    ]
  }
  return []
})

const branchAreaStyle = computed(() => ({
  minHeight: `${Math.max(56, (branches.value.length + 1) * 24)}px`,
}))
</script>

<template>
  <div
    class="relative bg-white rounded-lg shadow-sm border border-gray-200 w-[220px]"
  >
    <NodeViewHeader :node="node" :properties="properties" />
    <div :style="branchAreaStyle" />
    <div class="pointer-events-none absolute bottom-0 right-4 top-[37px]">
      <div
        v-for="(branch, index) in branches"
        :key="branch.id"
        class="absolute right-0 flex -translate-y-1/2 items-center justify-end"
        :style="{ top: `${((index + 1) * 100) / (branches.length + 1)}%` }"
      >
        <span class="text-xs text-gray-500 truncate max-w-[140px]">{{
          branch.label
        }}</span>
      </div>
    </div>
    <div v-if="properties?.nodeInfo" class="px-2 pb-2">
      <NodeInfoTag
        :summary="properties.nodeInfo.summary"
        :details="properties.nodeInfo.details"
      />
    </div>
  </div>
</template>
