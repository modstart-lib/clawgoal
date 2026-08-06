<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { listAllUsers } from '@/api/user'
import { Check, ChevronDown } from 'lucide-vue-next'

const { t } = useI18n()

export interface UserOption {
  id: number
  username: string
}

const props = defineProps<{
  modelValue: number | null
  placeholder?: string
  fetchUsers?: () => Promise<UserOption[]>
}>()

const emit = defineEmits<{
  'update:modelValue': [v: number | null]
}>()

const users = ref<UserOption[]>([])
const open = ref(false)

const selectedUser = computed(
  () => users.value.find((u) => u.id === props.modelValue) ?? null
)

async function loadUsers() {
  if (props.fetchUsers) {
    users.value = await props.fetchUsers()
  } else {
    users.value = await listAllUsers()
  }
}

onMounted(loadUsers)

function select(userId: number | null) {
  emit('update:modelValue', userId)
  open.value = false
}

// avatar color based on user id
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
</script>

<template>
  <div class="relative inline-block">
    <a-button
      class="inline-flex items-center gap-1.5 px-3"
      @click="open = !open"
    >
      <div v-if="selectedUser" class="flex items-center gap-1.5">
        <div
          class="w-5 h-5 rounded-full flex items-center justify-center text-white text-xs font-medium"
          :class="avatarColor(selectedUser.id)"
        >
          {{ initials(selectedUser.username) }}
        </div>
        <span class="text-sm">{{ selectedUser.username }}</span>
      </div>
      <span v-else class="text-gray-400 text-sm">
        {{ placeholder ?? t('common.selectUser') }}
      </span>
      <ChevronDown class="w-3 h-3 text-gray-400" aria-hidden="true" />
    </a-button>

    <div
      v-if="open"
      class="absolute z-50 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg min-w-[180px] max-h-60 overflow-y-auto"
      @click.stop
    >
      <div class="px-3 py-2 text-xs text-gray-400 border-b border-gray-100">
        {{ t('common.selectUser') }}
      </div>
      <div
        v-for="u in users"
        :key="u.id"
        class="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-gray-50 transition-colors"
        @click="select(u.id)"
      >
        <div
          class="w-6 h-6 rounded-full flex items-center justify-center text-white text-xs font-medium flex-shrink-0"
          :class="avatarColor(u.id)"
        >
          {{ initials(u.username) }}
        </div>
        <span class="text-sm flex-1">{{ u.username }}</span>
        <Check
          v-if="u.id === modelValue"
          class="w-4 h-4 text-primary"
          aria-hidden="true"
        />
      </div>
      <div
        class="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-gray-50 transition-colors border-t border-gray-100 text-gray-400"
        @click="select(null)"
      >
        <span class="text-sm">{{ t('common.clearAll') }}</span>
      </div>
    </div>
  </div>

  <!-- click outside to close -->
  <div v-if="open" class="fixed inset-0 z-40" @click="open = false" />
</template>
