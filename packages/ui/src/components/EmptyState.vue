<template>
  <div class="flex flex-col items-center justify-center py-20">
    <template v-if="loading">
      <div class="flex flex-col items-center gap-3">
        <Loader2
          class="w-6 h-6 animate-spin text-primary-500"
          aria-hidden="true"
        />
        <span class="text-sm text-gray-400 dark:text-gray-500">{{
          t('common.loading')
        }}</span>
      </div>
    </template>
    <template v-else>
      <a-empty :description="effectiveDescription">
        <slot></slot>
      </a-empty>
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Loader2 from '~icons/lucide/loader-2'

const { t } = useI18n()

const props = defineProps({
  description: {
    type: String,
    default: undefined,
  },
  loading: {
    type: Boolean,
    default: false,
  },
})

const effectiveDescription = computed(
  () => props.description ?? t('common.noData')
)
</script>
