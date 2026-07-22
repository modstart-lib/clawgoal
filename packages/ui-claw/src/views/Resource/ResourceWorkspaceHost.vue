<template>
  <div>
    <!-- 状态统计栏 -->
    <div class="flex items-center justify-between mb-4">
      <div
        class="flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400"
      >
        <span>{{
          $t('claw.resource.totalWorkspaceHosts', { count: connectors.length })
        }}</span>
        <span class="flex items-center gap-1">
          <span
            class="inline-block w-1.5 h-1.5 rounded-full bg-green-400"
          ></span>
          {{ $t('claw.resource.onlineCount', { count: onlineCount }) }}
        </span>
      </div>
      <div class="flex items-center gap-2">
        <a-button type="default" @click="() => loadList(true)">
          <div class="inline-flex items-center gap-1">
            <RefreshCw class="w-4 h-4" aria-hidden="true" />
            {{ $t('common.refresh') }}
          </div>
        </a-button>
        <a-button
          v-if="connectors.length > 0 && viewMode !== 'client'"
          type="primary"
          @click="modalVisible = true"
        >
          <div class="inline-flex items-center gap-1">
            <Plus class="w-4 h-4" aria-hidden="true" />
            {{ $t('common.add') }}
          </div>
        </a-button>
      </div>
    </div>

    <template v-if="connectors.length > 0">
      <div class="grid grid-cols-1 gap-4">
        <ResourceWorkspaceHostCard
          v-for="item in sortedConnectors"
          :key="item.id"
          :connector="item"
          @copy-url="copyUrl"
          @edit="handleEdit"
          @delete="handleDelete"
          @reset-token="handleResetToken"
          @open-ai-executors="handleOpenAiExecutors"
        />
      </div>
      <p
        v-if="viewMode !== 'client'"
        class="text-center text-xs text-gray-400 dark:text-gray-500 mt-6"
      >
        {{ $t('claw.resource.workspaceHostHint')
        }}<code class="font-mono">{{ connectorWsPath }}</code>
      </p>
    </template>

    <!-- 无记录：居中引导创建 -->
    <EmptyState
      v-if="connectors.length === 0"
      :description="$t('claw.resource.noWorkspaceHostsDesc')"
    >
      <a-button
        v-if="viewMode !== 'client'"
        type="primary"
        @click="modalVisible = true"
      >
        <div class="inline-flex items-center gap-1">
          <Plus class="w-4 h-4" aria-hidden="true" />
          {{ $t('claw.resource.addWorkspaceHost') }}
        </div>
      </a-button>
    </EmptyState>

    <ResourceWorkspaceHostAddModal
      v-model:open="modalVisible"
      @created="connectors.push($event)"
    />
    <ResourceWorkspaceHostEditModal
      v-model:open="editModalVisible"
      :connector="editingConnector"
      @updated="handleUpdated"
    />
    <ResourceWorkspaceHostAiExecutorModal
      v-model:open="aiExecutorModalVisible"
      :connector="aiExecutorConnector"
      @updated="handleUpdated"
    />
  </div>
</template>

<script setup lang="ts">
import { getApiBase, resolveApiPath } from '@/api/base'
import {
  deleteWorkspaceHost,
  getWorkspaceHostList,
  resetWorkspaceHostToken,
  type WorkspaceHostRow,
} from '@/claw/api/workspaceHost'
import EmptyState from '@/components/EmptyState.vue'
import { systemWs } from '@/utils/system'
import { copyText } from '@/utils/utils'
import { Modal, message } from 'ant-design-vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Plus from '~icons/lucide/plus'
import RefreshCw from '~icons/lucide/refresh-cw'
import ResourceWorkspaceHostAddModal from './ResourceWorkspaceHost/ResourceWorkspaceHostAddModal.vue'
import ResourceWorkspaceHostCard from './ResourceWorkspaceHost/ResourceWorkspaceHostCard.vue'
import ResourceWorkspaceHostEditModal from './ResourceWorkspaceHost/ResourceWorkspaceHostEditModal.vue'
import ResourceWorkspaceHostAiExecutorModal from './ResourceWorkspaceHost/ResourceWorkspaceHostAiExecutorModal.vue'
import { useSiteUrl, useAppEnvComputed } from '@/composables/setting'
import { testActionSet, testActionUnset } from '@/utils/test'

const { t } = useI18n()
const siteUrlStore = useSiteUrl()
const { viewMode } = useAppEnvComputed()

const connectors = ref<WorkspaceHostRow[]>([])
const LOCAL_WORKSPACE_HOST_ID = -1
const onlineCount = computed(
  () => connectors.value.filter((c) => c.status === 'online').length
)
// 本机工作主机始终排第一，其余按在线状态排序
const sortedConnectors = computed(() => {
  return [...connectors.value].sort((a, b) => {
    if (a.id === LOCAL_WORKSPACE_HOST_ID) return -1
    if (b.id === LOCAL_WORKSPACE_HOST_ID) return 1
    if (a.status === 'online' && b.status !== 'online') return -1
    if (a.status !== 'online' && b.status === 'online') return 1
    return 0
  })
})
const modalVisible = ref(false)
const editModalVisible = ref(false)
const editingConnector = ref<WorkspaceHostRow | null>(null)
const aiExecutorModalVisible = ref(false)
const aiExecutorConnector = ref<WorkspaceHostRow | null>(null)
const connectorWsPath = resolveApiPath('/websocket/workspaceHost')

const loadList = async (showToast = false) => {
  connectors.value = await getWorkspaceHostList()
  if (showToast) message.success(t('claw.resource.dataRefreshed'))
}

const handleEdit = (id: number) => {
  editingConnector.value = connectors.value.find((c) => c.id === id) ?? null
  editModalVisible.value = true
}

const handleOpenAiExecutors = (id: number) => {
  aiExecutorConnector.value = connectors.value.find((c) => c.id === id) ?? null
  aiExecutorModalVisible.value = true
}

const handleUpdated = (row: WorkspaceHostRow) => {
  const idx = connectors.value.findIndex((c) => c.id === row.id)
  if (idx !== -1) connectors.value[idx] = row
  // 同步更新 aiExecutorConnector 使弹窗内数据保持最新
  if (aiExecutorConnector.value?.id === row.id) aiExecutorConnector.value = row
}

const handleDelete = async (id: number) => {
  if (id === LOCAL_WORKSPACE_HOST_ID) return // 本机工作主机不可删除
  await deleteWorkspaceHost(id)
  connectors.value = connectors.value.filter((c) => c.id !== id)
  message.success(t('claw.resource.workspaceHostDeleted'))
}

const handleResetToken = (id: number) => {
  if (id === LOCAL_WORKSPACE_HOST_ID) return
  Modal.confirm({
    title: t('claw.resource.resetTokenConfirm'),
    okText: t('claw.resource.resetTokenBtn'),
    cancelText: t('claw.resource.cancelBtn'),
    onOk: async () => {
      const row = await resetWorkspaceHostToken(id)
      handleUpdated(row)
      message.success(t('claw.resource.tokenResetSuccess'))
    },
  })
}

const copyUrl = async (token: string) => {
  try {
    const base = getApiBase()
    let wsUrl: string
    if (base.startsWith('http://') || base.startsWith('https://')) {
      wsUrl = `${base}/websocket/workspaceHost`
    } else {
      wsUrl = `${siteUrlStore.siteUrl}${base}/websocket/workspaceHost`
    }
    const connectUrl = `${wsUrl}/${encodeURIComponent(token)}`
    const cmd = import.meta.env.DEV
      ? `cd packages/backend && pnpm cli connect ${connectUrl}`
      : `clawgoal connect ${connectUrl}`
    await copyText(cmd, false)
    message.success(t('claw.resource.urlCopied'))
  } catch {
    message.error(t('claw.resource.copyFailed'))
  }
}

onMounted(loadList)
onMounted(() => {
  systemWs.onThrottle('claw:workspaceHost:updated', onWorkspaceHostUpdated)
  testActionSet('list.refresh', () => loadList())
  testActionSet('list.add', () => {
    modalVisible.value = true
  })
  testActionSet('workspaceHost.resetToken', (id: number) => {
    return resetWorkspaceHostToken(id).then(handleUpdated)
  })
  testActionSet(
    'workspaceHost.waitExecutor',
    async (
      data?:
        | {
            id?: number
            title?: string
            executor?: string
            status?: string
            timeoutMs?: number
          }
        | number
    ) => {
      const options =
        typeof data === 'number'
          ? { id: data }
          : data || { id: LOCAL_WORKSPACE_HOST_ID }
      const executor = options.executor || 'opencode'
      const expectedStatus = options.status || 'online'
      const start = Date.now()
      const timeoutMs = options.timeoutMs ?? 60_000
      while (Date.now() - start < timeoutMs) {
        await loadList()
        const host = connectors.value.find((item) => {
          if (options.id !== undefined) return item.id === options.id
          if (options.title) return item.title === options.title
          return item.id === LOCAL_WORKSPACE_HOST_ID
        })
        const hasExecutor = host?.aiExecutors?.some(
          (item) => item.name === executor && item.enable !== false
        )
        if (host && host.status === expectedStatus && hasExecutor) return host
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
      throw new Error(`workspace host executor timeout: ${executor}`)
    }
  )
  testActionSet('workspaceHost.deleteById', async (id: number) => {
    await handleDelete(Number(id))
  })
})
onUnmounted(() => {
  systemWs.offThrottle('claw:workspaceHost:updated', onWorkspaceHostUpdated)
  testActionUnset('list.refresh')
  testActionUnset('list.add')
  testActionUnset('workspaceHost.resetToken')
  testActionUnset('workspaceHost.waitExecutor')
  testActionUnset('workspaceHost.deleteById')
})

const onWorkspaceHostUpdated = () => {
  loadList()
}
</script>
