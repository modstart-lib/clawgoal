<script setup lang="ts">
import { ref, onMounted, onUnmounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { Plus } from 'lucide-vue-next'
import { Modal, message } from 'ant-design-vue'
import type { Agent } from '@/types'
import { getRoleDetail } from '@/claw/api/agent'
import { useI18n } from 'vue-i18n'
import EmptyState from '@/components/EmptyState.vue'
import ListerTop from '@/components/ListerTop.vue'
import {
  listAgentWorkflowSettings,
  listAvailableAgentWorkflowSettings,
  addAgentWorkflowSetting,
  editAgentWorkflowSetting,
  deleteAgentWorkflowSetting,
  type AgentWorkflowSettingRecord,
} from '../../../api/agentWorkflowSetting'
import AgentWorkflowViewModal from './AgentWorkflowViewModal.vue'
import type { AgentWorkflowDefinition } from './AgentWorkflowViewModal.vue'
import AgentWorkflowAddCard from './AgentWorkflowAddCard.vue'
import AgentWorkflowCard from './AgentWorkflowCard.vue'
import AgentWorkflowSettingModal from './AgentWorkflowSettingModal.vue'
import AgentWorkflowTestRunModal from './AgentWorkflowTestRunModal.vue'
import { testActionSet, testActionUnset } from '@/utils/test'

const { t } = useI18n()
const router = useRouter()

const props = defineProps<{ agent: Agent }>()

const loading = ref(false)
const records = ref<AgentWorkflowSettingRecord[]>([])
const viewOpen = ref(false)
const activeWorkflow = ref<{
  name: string
  def: AgentWorkflowDefinition | null
  rawData?: any
} | null>(null)
const settingOpen = ref(false)
const testRunOpen = ref(false)
const activeRecord = ref<AgentWorkflowSettingRecord | null>(null)
const addOpen = ref(false)
const addLoading = ref(false)
const availableRecords = ref<AgentWorkflowSettingRecord[]>([])
const selectedWorkflowNames = ref<string[]>([])
const enableLoadingMap = ref<Record<string, boolean>>({})

async function load() {
  loading.value = true
  try {
    records.value = await listAgentWorkflowSettings(Number(props.agent.id))
  } finally {
    loading.value = false
  }
}

async function onView(record: AgentWorkflowSettingRecord) {
  if (record.source === 'user' && record.data) {
    // User-defined workflow: use raw data directly
    activeWorkflow.value = {
      name: record.workflowName,
      def: null,
      rawData: record.data,
    }
    viewOpen.value = true
    return
  }
  // Built-in agent workflow: get definition from role config
  const role = (await getRoleDetail(props.agent.roleName)) as any
  const workflowKey =
    record.workflowName.split('.').pop() ?? record.workflowName
  const def = role.agents?.[workflowKey]
  if (!def) return
  activeWorkflow.value = {
    name: record.workflowName,
    def: { ...def, models: def.models ?? {} } as AgentWorkflowDefinition,
  }
  viewOpen.value = true
}

function onSetting(record: AgentWorkflowSettingRecord) {
  activeRecord.value = record
  settingOpen.value = true
}

function onTestRun(record: AgentWorkflowSettingRecord) {
  activeRecord.value = record
  testRunOpen.value = true
}

function onEdit(record: AgentWorkflowSettingRecord) {
  if (!record.workflowId) return
  router.push(`/claw/workflow/${record.workflowId}/edit`)
}

async function toggleEnable(
  record: AgentWorkflowSettingRecord,
  enable: boolean
) {
  enableLoadingMap.value = {
    ...enableLoadingMap.value,
    [record.workflowName]: true,
  }
  try {
    await editAgentWorkflowSetting({
      agentId: Number(props.agent.id),
      workflowName: record.workflowName,
      enable,
    })
    records.value = records.value.map((item) =>
      item.workflowName === record.workflowName ? { ...item, enable } : item
    )
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : t('common.saveFailed'))
  } finally {
    enableLoadingMap.value = {
      ...enableLoadingMap.value,
      [record.workflowName]: false,
    }
  }
}

async function openAdd() {
  addOpen.value = true
  selectedWorkflowNames.value = []
  await loadAvailableRecords()
}

async function loadAvailableRecords() {
  addLoading.value = true
  try {
    availableRecords.value = await listAvailableAgentWorkflowSettings(
      Number(props.agent.id)
    )
  } finally {
    addLoading.value = false
  }
}

function toggleWorkflowSelection(workflowName: string) {
  if (selectedWorkflowNames.value.includes(workflowName)) {
    selectedWorkflowNames.value = selectedWorkflowNames.value.filter(
      (name) => name !== workflowName
    )
    return
  }
  selectedWorkflowNames.value = [...selectedWorkflowNames.value, workflowName]
}

async function submitAdd() {
  if (selectedWorkflowNames.value.length === 0) return
  addLoading.value = true
  try {
    await addAgentWorkflowSetting({
      agentId: Number(props.agent.id),
      workflowNames: selectedWorkflowNames.value,
    })
    addOpen.value = false
    await load()
  } finally {
    addLoading.value = false
  }
}

async function saveFirstSetting() {
  const record = activeRecord.value ?? records.value[0]
  if (!record) return
  const presetInputs: Record<string, unknown> = {}
  for (const field of record.inputSchema ?? []) {
    presetInputs[field.name] =
      field.defaultValue ??
      (field.dataType === 'array'
        ? []
        : field.dataType === 'object'
          ? {}
          : 'ui-test')
  }
  await editAgentWorkflowSetting({
    agentId: Number(props.agent.id),
    workflowName: record.workflowName,
    enable: true,
    presetInputs,
    agentFillInputs: [],
  })
  await load()
}

function confirmDelete(record: AgentWorkflowSettingRecord) {
  if (record.source !== 'user') return
  Modal.confirm({
    title: t('common.deleteTitle'),
    content: record.workflowTitle || record.workflowName,
    okText: t('common.delete'),
    okType: 'danger',
    cancelText: t('common.cancel'),
    async onOk() {
      try {
        await deleteAgentWorkflowSetting({
          agentId: Number(props.agent.id),
          workflowName: record.workflowName,
        })
        message.success(t('common.deleteSuccess'))
        await load()
      } catch (err: unknown) {
        message.error(
          err instanceof Error ? err.message : t('common.deleteFailed')
        )
      }
    },
  })
}

onMounted(() => {
  load()
  testActionSet('workflow.refresh', () => load())
  testActionSet('agentWorkflow.refresh', () => load())
  const viewWorkflow = (name: string) => {
    const item =
      records.value.find((p) => p.workflowName === name) ?? records.value[0]
    if (item && item.kind === 'agentWorkflow') onView(item)
  }
  testActionSet('workflow.view', viewWorkflow)
  testActionSet('workflow.openSetting', (name: string) => {
    const item =
      records.value.find((p) => p.workflowName === name) ?? records.value[0]
    if (item) onSetting(item)
  })
  testActionSet('agentWorkflow.openSetting', (name: string) => {
    const item =
      records.value.find((p) => p.workflowName === name) ?? records.value[0]
    if (item) onSetting(item)
  })
  testActionSet('workflow.openTestRun', (name: string) => {
    const item =
      records.value.find((p) => p.workflowName === name) ?? records.value[0]
    if (item) onTestRun(item)
  })
  testActionSet('workflow.add', () => openAdd())
  testActionSet('workflow.addFirst', async () => {
    await openAdd()
    if (availableRecords.value.length === 0) {
      addOpen.value = false
      await nextTick()
      return
    }
    selectedWorkflowNames.value = [availableRecords.value[0].workflowName]
    await nextTick()
    await submitAdd()
    await nextTick()
  })
  testActionSet('workflow.addByName', async (name: string) => {
    await openAdd()
    const matched = availableRecords.value.find(
      (record) => record.workflowName === name
    )
    if (!matched) {
      addOpen.value = false
      await nextTick()
      return
    }
    selectedWorkflowNames.value = [matched.workflowName]
    await nextTick()
    await submitAdd()
    await nextTick()
  })
  testActionSet('workflow.saveFirstSetting', () => saveFirstSetting())
  testActionSet(
    'agentWorkflow.saveSetting',
    async (data: {
      workflowName: string
      presetInputs?: Record<string, unknown>
      agentFillInputs?: string[]
      enable?: boolean
    }) => {
      await editAgentWorkflowSetting({
        agentId: Number(props.agent.id),
        workflowName: data.workflowName,
        enable: data.enable ?? true,
        presetInputs: data.presetInputs ?? {},
        agentFillInputs: data.agentFillInputs ?? [],
      })
      await load()
    }
  )
  testActionSet('agentWorkflow.addByName', async (name: string) => {
    await openAdd()
    const matched = availableRecords.value.find(
      (record) => record.workflowName === name
    )
    if (!matched) {
      addOpen.value = false
      await nextTick()
      return
    }
    selectedWorkflowNames.value = [matched.workflowName]
    await nextTick()
    await submitAdd()
    await nextTick()
  })
  testActionSet('agentWorkflow.saveFirstSetting', () => saveFirstSetting())
  testActionSet('workflow.toggleFirstEnable', async () => {
    const item = records.value[0]
    if (!item) return
    await toggleEnable(item, !item.enable)
  })
  testActionSet('workflow.deleteFirstUser', async () => {
    const item = records.value.find((record) => record.source === 'user')
    if (!item) return
    await deleteAgentWorkflowSetting({
      agentId: Number(props.agent.id),
      workflowName: item.workflowName,
    })
    await load()
  })
})
onUnmounted(() => {
  testActionUnset('workflow.refresh')
  testActionUnset('agentWorkflow.refresh')
  testActionUnset('workflow.view')
  testActionUnset('workflow.openSetting')
  testActionUnset('agentWorkflow.openSetting')
  testActionUnset('workflow.openTestRun')
  testActionUnset('workflow.add')
  testActionUnset('workflow.addFirst')
  testActionUnset('workflow.addByName')
  testActionUnset('agentWorkflow.addByName')
  testActionUnset('workflow.saveFirstSetting')
  testActionUnset('agentWorkflow.saveSetting')
  testActionUnset('agentWorkflow.saveFirstSetting')
  testActionUnset('workflow.toggleFirstEnable')
  testActionUnset('workflow.deleteFirstUser')
})
</script>

<template>
  <div class="p-5">
    <a-spin :spinning="loading">
      <ListerTop :loading="loading" :total="records.length" @refresh="load">
        <template #actions>
          <a-button
            v-if="records.length > 0 || loading"
            type="primary"
            @click="openAdd"
          >
            <div class="inline-flex items-center gap-1">
              <Plus class="w-4 h-4" aria-hidden="true" />{{
                t('claw.agent.workflowAdd')
              }}
            </div>
          </a-button>
        </template>
      </ListerTop>
      <EmptyState
        v-if="!loading && records.length === 0"
        :description="t('claw.agent.workflowEmpty')"
      >
        <a-button type="primary" @click="openAdd">
          <div class="inline-flex items-center gap-1">
            <Plus class="w-4 h-4" aria-hidden="true" />{{
              t('claw.agent.workflowAdd')
            }}
          </div>
        </a-button>
      </EmptyState>
      <div v-else class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <AgentWorkflowCard
          v-for="record in records"
          :key="record.workflowName"
          :record="record"
          :enable-loading="enableLoadingMap[record.workflowName]"
          @setting="onSetting"
          @view="onView"
          @edit="onEdit"
          @delete="confirmDelete"
          @test-run="onTestRun"
          @toggle-enable="toggleEnable"
        />
      </div>
    </a-spin>

    <AgentWorkflowViewModal
      v-model:open="viewOpen"
      :agent-name="agent.title"
      :workflow-name="activeWorkflow?.name ?? ''"
      :workflow="activeWorkflow?.def ?? null"
      :raw-data="activeWorkflow?.rawData ?? null"
    />
    <AgentWorkflowSettingModal
      v-model:open="settingOpen"
      :agent-id="Number(agent.id)"
      :record="activeRecord"
      @saved="load"
    />
    <AgentWorkflowTestRunModal
      v-model:open="testRunOpen"
      :agent-id="Number(agent.id)"
      :record="activeRecord"
    />
    <a-modal
      v-model:open="addOpen"
      :title="t('claw.agent.workflowAddTitle')"
      :confirm-loading="addLoading"
      :ok-button-props="{ disabled: selectedWorkflowNames.length === 0 }"
      width="var(--modal-width-default)"
      @ok="submitAdd"
    >
      <a-spin :spinning="addLoading">
        <ListerTop
          :loading="addLoading"
          :total="availableRecords.length"
          @refresh="loadAvailableRecords"
        />
        <EmptyState
          v-if="!addLoading && availableRecords.length === 0"
          :description="t('claw.agent.workflowAddEmpty')"
        />
        <div
          v-else
          class="flex max-h-[52vh] flex-col gap-2 overflow-y-auto pr-1"
        >
          <AgentWorkflowAddCard
            v-for="record in availableRecords"
            :key="record.workflowName"
            :record="record"
            :selected="selectedWorkflowNames.includes(record.workflowName)"
            @toggle="toggleWorkflowSelection"
          />
        </div>
      </a-spin>
    </a-modal>
  </div>
</template>
