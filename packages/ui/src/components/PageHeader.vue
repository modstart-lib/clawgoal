<template>
  <div
    class="flex flex-wrap justify-between items-center gap-4 mb-4 relative py-1"
  >
    <div class="flex items-center gap-2">
      <!-- Back button -->
      <a-button v-if="back" type="text" size="small" @click="handleBack">
        <ArrowLeft
          class="w-5 h-5 text-gray-600 dark:text-gray-400"
          aria-hidden="true"
        />
      </a-button>
      <!-- Title -->
      <slot name="title">
        <div class="flex items-center gap-3 relative z-10">
          <div
            v-if="!back"
            class="w-1.5 h-7 bg-gradient-to-b from-primary to-primary-hover rounded-full shadow-primary/30"
          ></div>
          <div
            class="text-2xl md:text-2xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-primary to-primary-hover dark:from-primary-400 dark:to-primary-hover drop-shadow-sm"
          >
            {{ title }}
          </div>
        </div>
      </slot>
    </div>
    <div
      v-if="$slots.action || $slots.extra"
      class="flex gap-3 items-center relative z-10"
    >
      <slot name="action"></slot>
      <slot name="extra"></slot>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import ArrowLeft from '~icons/lucide/arrow-left'

/**
 * PageHeader generic page header component
 *
 * @prop title - Page title (optional when using #title slot)
 * @prop back - Show back button. String = route path, true = router.back()
 * @slot title - Custom title content (replaces gradient title)
 * @slot action - Action buttons slot (right side)
 * @slot extra - Extra content slot (right side, after action)
 */
interface Props {
  title?: string
  back?: string | boolean
}

const props = withDefaults(defineProps<Props>(), {
  title: '',
  back: false,
})

const router = useRouter()

function handleBack() {
  if (typeof props.back === 'string') {
    router.push(props.back)
  } else {
    router.back()
  }
}
</script>
