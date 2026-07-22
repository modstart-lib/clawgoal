<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { Plus } from 'lucide-vue-next'
import ListerTop from '@/components/ListerTop.vue'
import LoadingState from '@/components/LoadingState.vue'
import EmptyState from '@/components/EmptyState.vue'
import { testActionSet, testActionUnset } from '@/utils/test'
import PageHeader from '@/components/PageHeader.vue'
import WorkflowCard from './Workflow/WorkflowCard.vue'
import WorkflowAddModal from './Workflow/WorkflowAddModal.vue'
import WorkflowLogDialog from './Workflow/WorkflowLogDialog.vue'
import WorkflowLogViewDialog from './Workflow/WorkflowLogViewDialog.vue'
import WorkflowHookModal from './Workflow/WorkflowHookModal.vue'
import { listWorkflows, type Workflow } from './Workflow/api/workflow'
import { useRouter } from 'vue-router'

const router = useRouter()
const loading = ref(false)
const keyword = ref('')
const records = ref<Workflow[]>([])
const addModalRef = ref<InstanceType<typeof WorkflowAddModal> | null>(null)
const logDialogRef = ref<InstanceType<typeof WorkflowLogDialog> | null>(null)
const logViewDialogRef = ref<InstanceType<typeof WorkflowLogViewDialog> | null>(
  null
)
const hookModalRef = ref<InstanceType<typeof WorkflowHookModal> | null>(null)

const filteredRecords = computed(() => {
  return records.value.filter((r) => {
    if (!keyword.value) return true
    return (r.title || r.name).includes(keyword.value)
  })
})

async function load() {
  loading.value = true
  try {
    records.value = await listWorkflows({ source: 'user' })
  } finally {
    loading.value = false
  }
}

onMounted(load)

onMounted(() => {
  testActionSet('list.refresh', () => load())
  testActionSet('list.add', () => addModalRef.value?.show())
  testActionSet('list.search', (kw: string) => {
    keyword.value = kw
  })
  testActionSet('list.openFirstReadonly', () => {
    const record = records.value.find((item) => item.readonly)
    if (record) onView(record)
  })
  testActionSet('list.openFirstUser', () => {
    const record = records.value.find((item) => !item.readonly)
    if (record) onView(record)
  })
  testActionSet('list.openByTitle', (title: string) => {
    const record = records.value.find((item) => item.title === title)
    if (record) onView(record)
  })
})
onUnmounted(() => {
  testActionUnset('list.refresh')
  testActionUnset('list.add')
  testActionUnset('list.search')
  testActionUnset('list.openFirstReadonly')
  testActionUnset('list.openFirstUser')
  testActionUnset('list.openByTitle')
})

function onEdit(id: number) {
  router.push(`/claw/workflow/${id}/edit`)
}
function onView(record: Workflow) {
  if (record.readonly) {
    router.push({
      path: '/claw/workflow/0/edit',
      query: {
        name: record.name,
        agentId: record.agentIds[0] ? String(record.agentIds[0]) : undefined,
      },
    })
    return
  }
  onEdit(record.id)
}
function onLogs(id: number) {
  logDialogRef.value?.show(id)
}
function onHook(record: Workflow) {
  hookModalRef.value?.show(record)
}
function onViewLog(logId: number) {
  logViewDialogRef.value?.show(logId)
}
</script>

<script lang="ts">
export default { name: 'ClawWorkflow' }
</script>

<template>
  <div class="h-full flex flex-col">
    <PageHeader :title="$t('flow.router.title')" />
    <ListerTop
      :loading="loading"
      :total="filteredRecords.length"
      @refresh="load"
    >
      <a-input-search
        v-model:value="keyword"
        :placeholder="$t('flow.search.placeholder')"
        allow-clear
        style="width: 240px"
      />
      <template #actions>
        <a-button type="primary" @click="addModalRef?.show()">
          <div class="inline-flex items-center gap-1">
            <Plus class="w-4 h-4" aria-hidden="true" />{{ $t('flow.add') }}
          </div>
        </a-button>
      </template>
    </ListerTop>
    <div class="flex-1 overflow-y-auto">
      <LoadingState :loading="loading">
        <div v-if="filteredRecords.length > 0" class="grid grid-cols-1 gap-3">
          <WorkflowCard
            v-for="record in filteredRecords"
            :key="`${record.source}:${record.name}:${record.id}`"
            :record="record"
            @edit="onView"
            @logs="onLogs"
            @hook="onHook"
            @refresh="load"
          />
        </div>
        <EmptyState
          v-else-if="records.length === 0"
          :loading="loading"
          :description="$t('flow.noData')"
        >
          <a-button type="primary" @click="addModalRef?.show()">
            <div class="inline-flex items-center gap-1">
              <Plus class="w-4 h-4" aria-hidden="true" />{{ $t('flow.add') }}
            </div>
          </a-button>
        </EmptyState>
        <div
          v-else
          class="py-12 text-center text-sm text-gray-400 dark:text-gray-500"
        >
          {{ $t('flow.filterEmpty') }}
        </div>
      </LoadingState>
    </div>
    <WorkflowAddModal ref="addModalRef" @added="load" />
    <WorkflowLogDialog ref="logDialogRef" @view="onViewLog" />
    <WorkflowLogViewDialog ref="logViewDialogRef" />
    <WorkflowHookModal ref="hookModalRef" @updated="load" />
  </div>
</template>
