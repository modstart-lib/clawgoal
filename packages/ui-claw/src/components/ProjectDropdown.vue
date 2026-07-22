<template>
  <a-dropdown v-model:open="dropdownOpen" :trigger="['click']">
    <!-- Trigger: current project display -->
    <div
      class="flex items-center gap-1 cursor-pointer hover:opacity-75 transition-opacity"
    >
      <div
        class="text-xl md:text-2xl font-bold flex items-center gap-2"
        :style="{ color: currentProject?.color || '#6366f1' }"
      >
        <IconViewer
          v-if="currentProject?.logo"
          :name="currentProject.logo"
          class="w-6 h-6 shrink-0"
        />
        {{ currentProject?.title || t('common.loading') }}
      </div>
      <span
        v-if="currentProject"
        class="text-xs font-mono text-gray-400 dark:text-gray-500 bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded"
        >#{{ currentProject.id }}</span
      >
      <ChevronDown class="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
    </div>

    <!-- Overlay: search + scrollable project list -->
    <template #overlay>
      <div
        class="bg-white dark:bg-gray-800 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700 min-w-[220px] flex flex-col"
        style="max-height: 90vh"
      >
        <!-- Search input -->
        <div class="p-2 shrink-0 border-b border-gray-200 dark:border-gray-600">
          <a-input
            v-model:value="keyword"
            :placeholder="t('claw.compProjectDropdown.searchPlaceholder')"
            size="small"
            allow-clear
          >
            <template #prefix>
              <Search class="w-3.5 h-3.5 text-gray-400" />
            </template>
          </a-input>
        </div>

        <!-- Project list -->
        <div class="overflow-y-auto flex-1 py-1">
          <div
            v-for="p in filteredProjects"
            :key="p.id"
            class="flex items-center gap-2 px-3 py-2 cursor-pointer text-sm transition-colors"
            :class="
              p.id === projectId
                ? 'font-semibold bg-gray-100 dark:bg-gray-700 text-gray-900 dark:text-gray-100'
                : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50'
            "
            @click="handleSelect(p.id)"
          >
            <IconViewer v-if="p.logo" :name="p.logo" class="w-5 h-5 shrink-0" />
            <span class="truncate">{{ p.title }}</span>
          </div>
          <div
            v-if="filteredProjects.length === 0 && !loading"
            class="px-3 py-4 text-center text-gray-400 text-sm"
          >
            {{ t('claw.compProjectDropdown.noMatch') }}
          </div>
          <div
            v-if="loading"
            class="px-3 py-4 text-center text-gray-400 text-sm"
          >
            {{ t('common.loading') }}
          </div>
        </div>
      </div>
    </template>
  </a-dropdown>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useProjectStore } from '@/claw/stores/project'
import IconViewer from '@/components/IconViewer.vue'
import ChevronDown from '~icons/lucide/chevron-down'
import Search from '~icons/lucide/search'
import { testActionSet, testActionUnset } from '@/utils/test'
import { onMounted, onUnmounted } from 'vue'

const props = defineProps<{
  projectId: number
}>()

const emit = defineEmits<{
  select: [id: number]
}>()

const { t } = useI18n()
const { projects, loading } = useProjectStore()

const dropdownOpen = ref(false)
const keyword = ref('')

const currentProject = computed(() => {
  return projects.value.find((p) => p.id === props.projectId) || null
})

const filteredProjects = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw) return projects.value
  return projects.value.filter(
    (p) => p.title.toLowerCase().includes(kw) || String(p.id).includes(kw)
  )
})

const handleSelect = (projectId: number) => {
  dropdownOpen.value = false
  keyword.value = ''
  emit('select', projectId)
}

onMounted(() => {
  testActionSet('project.dropdown.search', (kw: string) => {
    keyword.value = kw ?? ''
  })
  testActionSet('project.dropdown.select', (id: string) => {
    const pid = parseInt(id)
    if (!isNaN(pid)) handleSelect(pid)
  })
})

onUnmounted(() => {
  testActionUnset('project.dropdown.search')
  testActionUnset('project.dropdown.select')
})

watch(dropdownOpen, (open) => {
  if (!open) {
    keyword.value = ''
  }
})
</script>
