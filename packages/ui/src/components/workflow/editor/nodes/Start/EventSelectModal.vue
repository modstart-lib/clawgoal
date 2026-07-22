<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { getWorkflowEventGroups, type WorkflowEventGroup } from '@/api/event'

const { t } = useI18n()

defineProps<{ visible: boolean }>()
const emit = defineEmits<{
  close: []
  select: [name: string]
}>()

const keyword = ref('')
const activeGroup = ref<string>('all')
const eventGroups = ref<WorkflowEventGroup[]>([])
const loading = ref(true)
const loadError = ref('')

onMounted(async () => {
  try {
    eventGroups.value = await getWorkflowEventGroups()
  } catch (err: any) {
    loadError.value = err?.message || t('workflowEditor.eventLoadError')
  } finally {
    loading.value = false
  }
})

const filteredGroups = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  const groups = eventGroups.value

  let result = groups.map((g) => ({
    ...g,
    events: kw
      ? g.events.filter(
          (e) =>
            e.name.toLowerCase().includes(kw) ||
            e.title.toLowerCase().includes(kw) ||
            e.description.toLowerCase().includes(kw)
        )
      : g.events,
  }))

  if (activeGroup.value !== 'all') {
    result = result.filter((g) => g.name === activeGroup.value)
  }

  return result.filter((g) => g.events.length > 0)
})

function onSearch(val: string) {
  keyword.value = val
}

function onSelect(name: string) {
  emit('select', name)
}

function onGroupChange(val: string) {
  activeGroup.value = val
}

const allGroups = computed(() => [
  { name: 'all', title: t('workflowEditor.eventAllGroups') },
  ...eventGroups.value,
])
</script>

<template>
  <a-modal
    :open="visible"
    :width="640"
    :footer="null"
    :title="t('workflowEditor.eventSelectTitle')"
    :destroy-on-close="true"
    @cancel="emit('close')"
  >
    <div class="space-y-3">
      <!-- Loading -->
      <div v-if="loading" class="flex items-center justify-center py-8">
        <a-spin size="small" />
        <span class="text-xs text-gray-400 ml-2">{{
          t('workflowEditor.eventLoading')
        }}</span>
      </div>

      <!-- Error -->
      <div v-else-if="loadError" class="text-xs text-red-400 text-center py-8">
        {{ loadError }}
      </div>

      <template v-else>
        <!-- Group tabs -->
        <div class="flex flex-wrap gap-1">
          <a-tag
            v-for="g in allGroups"
            :key="g.name"
            :color="activeGroup === g.name ? 'blue' : 'default'"
            class="cursor-pointer text-xs"
            @click="onGroupChange(g.name)"
          >
            {{ g.title }}
          </a-tag>
        </div>

        <!-- Search -->
        <a-input-search
          v-model:value="keyword"
          :placeholder="t('workflowEditor.eventSearchPlaceholder')"
          @search="onSearch"
          @change="onSearch(keyword)"
        />

        <!-- Event list -->
        <div class="max-h-96 overflow-y-auto space-y-3 -mx-2 px-2">
          <div v-for="group in filteredGroups" :key="group.name">
            <div class="text-xs font-medium text-gray-500 mb-1 px-1">
              {{ group.title }}
            </div>
            <div
              v-for="evt in group.events"
              :key="evt.name"
              class="flex items-center justify-between px-3 py-2 rounded-md cursor-pointer hover:bg-gray-50 transition-colors"
              @click="onSelect(evt.name)"
            >
              <div class="flex-1 min-w-0">
                <div class="text-xs font-mono text-primary truncate">
                  {{ evt.name }}
                </div>
                <div class="text-xs text-gray-700 truncate">
                  {{ evt.title }}
                </div>
                <div class="text-[10px] text-gray-400 truncate">
                  {{ evt.description }}
                </div>
              </div>
              <div class="text-[10px] text-gray-400 ml-2 shrink-0">
                {{ evt.params.join(', ') }}
              </div>
            </div>
          </div>
          <div
            v-if="filteredGroups.length === 0"
            class="text-xs text-gray-400 text-center py-8"
          >
            {{ t('workflowEditor.eventNoMatch') }}
          </div>
        </div>
      </template>
    </div>
  </a-modal>
</template>
