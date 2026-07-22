<template>
  <div
    v-if="iconComponent"
    class="flex items-center justify-center shrink-0"
    :style="containerStyle"
  >
    <component
      :is="iconComponent"
      :style="{ color: textColor, fontSize: size * 0.48 + 'px' }"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { getIconComponent } from './icons/icons'
import { getIconBg, DEFAULT_ICON_COLOR } from './icons/iconColors'

const props = withDefaults(
  defineProps<{
    icon?: string | null
    color?: string | null
    size?: number
  }>(),
  {
    size: 40,
  }
)

const iconComponent = computed(() => {
  if (!props.icon) return null
  return getIconComponent(props.icon)
})

const bg = computed(() => getIconBg(props.color || DEFAULT_ICON_COLOR))

const textColor = '#fff'

const containerStyle = computed(() => ({
  width: (props.size ?? 40) + 'px',
  height: (props.size ?? 40) + 'px',
  borderRadius: (props.size ?? 40) * 0.28 + 'px',
  background: bg.value,
  boxShadow: '0 4px 12px -4px rgba(0,0,0,0.25)',
}))
</script>
