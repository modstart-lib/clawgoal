<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import NodeViewHeader from '../../components/NodeViewHeader.vue'

const { t } = useI18n()
const props = defineProps<{ node: any; properties: any }>()

function outputLabel(output: any) {
  if (output.label) return output.label
  if (['output_default', 'yes', 'ok', 'true'].includes(output.id))
    return t('workflowEditor.conditionYes')
  if (['output_else', 'else', 'no', 'false'].includes(output.id))
    return t('workflowEditor.conditionNo')
  return output.id
}

const branches = computed(() => {
  const outputs = props.properties?.outputs
  if (outputs && Array.isArray(outputs) && outputs.length > 0) {
    return outputs.map((output: any) => ({
      id: output.id,
      label: outputLabel(output),
    }))
  }
  const conds = props.properties?.data?.conditions
  if (conds && Array.isArray(conds) && conds.length > 0) {
    return [
      ...conds.map((c: any) => ({ id: c.id, label: c.label })),
      { id: 'else', label: t('workflowEditor.conditionNo') },
    ]
  }
  return [
    { id: 'output_default', label: t('workflowEditor.conditionYes') },
    { id: 'output_else', label: t('workflowEditor.conditionNo') },
  ]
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
  </div>
</template>
