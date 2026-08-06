<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  userId?: number | null
  username?: string
  userMap?: Record<number, string>
}>()

function avatarColor(id: number): string {
  const colors = [
    'bg-blue-500',
    'bg-green-500',
    'bg-purple-500',
    'bg-amber-500',
    'bg-teal-500',
    'bg-pink-500',
    'bg-indigo-500',
    'bg-cyan-500',
  ]
  return colors[Math.abs(id) % colors.length]
}

function initials(name: string): string {
  return name.charAt(0).toUpperCase()
}

const displayName = computed(() => {
  if (props.username) return props.username
  if (props.userId && props.userMap) return props.userMap[props.userId] ?? null
  return null
})
</script>

<template>
  <span v-if="displayName" class="inline-flex items-center gap-1.5">
    <div
      class="w-5 h-5 rounded-full flex items-center justify-center text-white text-xs font-medium shrink-0"
      :class="avatarColor(userId ?? 0)"
    >
      {{ initials(displayName) }}
    </div>
    <span class="text-sm">{{ displayName }}</span>
  </span>
  <span v-else class="text-gray-300">—</span>
</template>
