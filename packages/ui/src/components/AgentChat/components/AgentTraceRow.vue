<template>
  <div
    v-bind="$attrs"
    :data-testid="testId"
    class="agent-chat-trace-row border-b border-slate-100 last:border-b-0 dark:border-slate-800"
  >
    <div
      class="flex min-w-0 items-center gap-1.5 px-0 py-0.5 text-sm"
      :class="expandable || clickable ? 'cursor-pointer' : ''"
      @click="handleRowClick"
    >
      <span class="inline-flex h-5 w-5 shrink-0 items-center justify-center">
        <slot name="icon" />
      </span>
      <slot name="main" />
      <ChevronDown
        v-if="expandable"
        data-testid="agent-chat-trace-toggle"
        class="w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform"
        :class="expanded ? '' : '-rotate-90'"
        aria-hidden="true"
      />
      <ChevronRight
        v-else-if="clickable"
        data-testid="agent-chat-trace-toggle"
        class="w-3.5 h-3.5 shrink-0 text-slate-400"
        aria-hidden="true"
      />
    </div>
    <div
      v-if="expanded && expandable"
      class="mb-1 rounded border border-slate-100 bg-slate-50/70 p-2 text-xs dark:border-slate-800 dark:bg-slate-900/40"
      @click.stop
    >
      <slot name="detail" />
    </div>
  </div>
</template>

<script setup lang="ts">
import ChevronDown from '~icons/lucide/chevron-down'
import ChevronRight from '~icons/lucide/chevron-right'
import { ref } from 'vue'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    testId?: string
    expandable?: boolean
    clickable?: boolean
    defaultExpanded?: boolean
  }>(),
  {
    testId: undefined,
    expandable: false,
    clickable: false,
    defaultExpanded: false,
  }
)

const emit = defineEmits<{
  (e: 'row-click'): void
}>()

const expanded = ref(props.defaultExpanded)

function handleRowClick() {
  if (props.expandable) {
    emit('row-click')
    expanded.value = !expanded.value
    return
  }
  if (props.clickable) emit('row-click')
}
</script>
