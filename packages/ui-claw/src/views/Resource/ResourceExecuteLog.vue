<template>
  <div>
    <ListerTop>
      <a-input-search
        v-model:value="keyword"
        :placeholder="$t('claw.resource.executeLogSearchPlaceholder')"
        allow-clear
        @search="onSearch"
        @press-enter="onSearch"
      />
      <template #actions>
        <a-button
          v-if="records.length > 0 || loading"
          class="inline-flex items-center gap-1"
          @click="loadData"
        >
          <RefreshCw class="w-4 h-4" aria-hidden="true" />
          {{ $t('claw.resource.refresh') }}
        </a-button>
      </template>
    </ListerTop>

    <a-table
      :data-source="records"
      :columns="columns"
      :loading="loading"
      :pagination="{
        current: page,
        pageSize: pageSize,
        total,
        showSizeChanger: true,
        showTotal: (t: number) => $t('claw.resource.totalCount', { count: t }),
      }"
      row-key="id"
      size="middle"
      @change="onTableChange"
    >
      <template #bodyCell="{ column, record }">
        <!-- AI 执行器名称 -->
        <template v-if="column.key === 'aiExecutor'">
          <span class="font-medium">{{
            record.ai_executor_title || record.ai_executor_name
          }}</span>
          <span v-if="record.model" class="text-gray-400 text-xs ml-1"
            >({{ record.model }})</span
          >
        </template>

        <!-- 工作主机 -->
        <template v-if="column.key === 'workspaceHost'">
          <span>{{
            record.workspace_host_title || record.workspace_host_name || '-'
          }}</span>
        </template>

        <!-- 状态 -->
        <template v-if="column.key === 'status'">
          <a-tag :color="statusColor(record.status)">
            {{ statusLabel(record.status) }}
          </a-tag>
        </template>

        <!-- 耗时 -->
        <template v-if="column.key === 'duration'">
          <span v-if="record.duration_ms != null">{{
            formatDuration(record.duration_ms)
          }}</span>
          <span v-else class="text-gray-400">-</span>
        </template>

        <!-- 提示词长度 -->
        <template v-if="column.key === 'promptLen'">
          <span v-if="record.prompt_len != null">{{
            record.prompt_len.toLocaleString()
          }}</span>
          <span v-else class="text-gray-400">-</span>
        </template>

        <!-- 时间 -->
        <template v-if="column.key === 'time'">
          <DatetimeViewer :datetime="record.created_at" />
        </template>

        <!-- 操作 -->
        <template v-if="column.key === 'action'">
          <div class="inline-flex items-center gap-1">
            <a-button
              type="text"
              class="inline-flex items-center"
              @click="openDetail(record)"
            >
              <FileText class="w-4 h-4" aria-hidden="true" />
            </a-button>
            <a-button
              type="text"
              danger
              class="inline-flex items-center"
              @click="handleDelete(record)"
            >
              <Trash2 class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </div>
        </template>
      </template>

      <template #emptyText>
        <EmptyState>
          <template v-if="keyword">
            {{ $t('claw.resource.executeLogNoSearchResult') }}
          </template>
          <template v-else>
            {{ $t('claw.resource.executeLogEmpty') }}
          </template>
        </EmptyState>
      </template>
    </a-table>

    <!-- 详情抽屉 -->
    <a-drawer
      v-model:open="drawerVisible"
      :title="$t('claw.resource.executeLogDetailTitle')"
      width="var(--modal-width-large)"
      placement="right"
    >
      <template v-if="detailRecord">
        <div class="mb-4 p-3 bg-gray-50 rounded-lg text-sm space-y-1">
          <div class="flex items-center gap-2">
            <span class="text-gray-500 w-20 shrink-0"
              >{{ $t('claw.resource.executeLogFieldExecutor') }}:</span
            >
            <span>{{
              detailRecord.ai_executor_title || detailRecord.ai_executor_name
            }}</span>
            <span v-if="detailRecord.model" class="text-gray-400"
              >({{ detailRecord.model }})</span
            >
          </div>
          <div class="flex items-center gap-2">
            <span class="text-gray-500 w-20 shrink-0"
              >{{ $t('claw.resource.executeLogFieldHost') }}:</span
            >
            <span>{{
              detailRecord.workspace_host_title ||
              detailRecord.workspace_host_name ||
              '-'
            }}</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-gray-500 w-20 shrink-0"
              >{{ $t('claw.resource.executeLogFieldCwd') }}:</span
            >
            <span class="font-mono text-xs truncate">{{
              detailRecord.cwd || '-'
            }}</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-gray-500 w-20 shrink-0"
              >{{ $t('claw.resource.executeLogFieldStatus') }}:</span
            >
            <a-tag :color="statusColor(detailRecord.status)">{{
              statusLabel(detailRecord.status)
            }}</a-tag>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-gray-500 w-20 shrink-0"
              >{{ $t('claw.resource.executeLogFieldDuration') }}:</span
            >
            <span>{{
              detailRecord.duration_ms != null
                ? formatDuration(detailRecord.duration_ms)
                : '-'
            }}</span>
          </div>
          <div class="flex items-start gap-2">
            <span class="text-gray-500 w-20 shrink-0"
              >{{ $t('claw.resource.executeLogFieldResult') }}:</span
            >
            <span class="text-gray-600">{{
              detailRecord.result_msg || '-'
            }}</span>
          </div>
          <div v-if="detailLogLines" class="flex items-center gap-2">
            <span class="text-gray-500 w-20 shrink-0"
              >{{ $t('claw.resource.executeLogFieldLines') }}:</span
            >
            <span
              >{{ detailLogLines.length }}
              {{ $t('claw.resource.executeLogFieldLinesUnit') }}</span
            >
          </div>
        </div>

        <!-- 日志内容 -->
        <div v-if="detailLogLines && detailLogLines.length > 0">
          <div class="flex items-center justify-between mb-2">
            <h4 class="text-sm font-medium text-gray-700">
              {{ $t('claw.resource.executeLogPacketTitle') }}
            </h4>
            <a-button
              size="small"
              class="inline-flex items-center gap-1"
              @click="copyLogText"
            >
              <Copy class="w-3.5 h-3.5" aria-hidden="true" />
              {{ $t('claw.resource.copyBtn') }}
            </a-button>
          </div>
          <div
            ref="logContainerRef"
            class="bg-gray-900 text-gray-100 rounded-lg p-3 font-mono text-xs leading-relaxed max-h-[60vh] overflow-auto whitespace-pre-wrap break-all"
          >
            <div
              v-for="(line, i) in formattedLogLines"
              :key="i"
              class="hover:bg-gray-800 px-1 rounded"
            >
              <span class="text-gray-500 mr-2 select-none">{{ i + 1 }}</span>
              <span :class="lineClass(line)">{{ line.text }}</span>
            </div>
          </div>
        </div>
        <div v-else class="text-gray-400 text-sm text-center py-8">
          {{ $t('claw.resource.executeLogNoPackets') }}
        </div>
      </template>
    </a-drawer>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { message, type TablePaginationConfig } from 'ant-design-vue'
import ListerTop from '@/components/ListerTop.vue'
import EmptyState from '@/components/EmptyState.vue'
import DatetimeViewer from '@/components/DatetimeViewer.vue'
import FileText from '~icons/lucide/file-text'
import Trash2 from '~icons/lucide/trash-2'
import RefreshCw from '~icons/lucide/refresh-cw'
import Copy from '~icons/lucide/copy'
import {
  paginateExecuteLogs,
  getExecuteLogDetail,
  deleteExecuteLog,
  type WorkspaceHostExecuteLogRow,
} from '@/claw/api/workspaceHost'
import { copyText } from '@/utils/utils'
import { testActionSet, testActionUnset } from '@/utils/test'

// ─── 列表状态 ──────────────────────────────────────────────────────────────

const records = ref<WorkspaceHostExecuteLogRow[]>([])
const loading = ref(false)
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const keyword = ref('')

// ─── 详情状态 ──────────────────────────────────────────────────────────────

const drawerVisible = ref(false)
const detailRecord = ref<WorkspaceHostExecuteLogRow | null>(null)
const detailLogLines = ref<Record<string, unknown>[] | null>(null)
const logContainerRef = ref<HTMLElement | null>(null)

// ─── 列定义 ────────────────────────────────────────────────────────────────

const columns = [
  { title: 'ID', dataIndex: 'id', key: 'id', width: 70 },
  { title: 'AI 执行器', key: 'aiExecutor', width: 160 },
  { title: '工作主机', key: 'workspaceHost', width: 120 },
  { title: '状态', key: 'status', width: 80 },
  { title: '耗时', key: 'duration', width: 80 },
  { title: '提示长度', key: 'promptLen', width: 80 },
  { title: '时间', key: 'time', width: 160 },
  { title: '操作', key: 'action', width: 80 },
]

// ─── 美化日志行 ─────────────────────────────────────────────────────────────

interface FormattedLogLine {
  text: string
  type: 'normal' | 'start' | 'end' | 'jsonrpc' | 'error'
}

const formattedLogLines = computed<FormattedLogLine[]>(() => {
  if (!detailLogLines.value) return []
  return detailLogLines.value.map((line) => {
    const type = line.type as string
    const dir = line.direction as string
    if (type === 'session_start' || type === 'session_end') {
      return {
        text: `// ${type}: ${JSON.stringify(line)}`,
        type: type === 'session_end' ? 'end' : 'start',
      }
    }
    if (dir) {
      const prefix =
        dir === 'clientToAgent' ? '→ CLIENT → AGENT' : '← AGENT → CLIENT'
      const msg = line.message
      let method = ''
      if (msg && typeof msg === 'object') {
        const m = msg as Record<string, unknown>
        method = m['method'] ? String(m['method']) : ''
      }
      const text = `${prefix}${method ? ` [${method}]` : ''} ${JSON.stringify(msg)}`
      return { text, type: 'jsonrpc' }
    }
    // 其他日志行
    return { text: JSON.stringify(line), type: 'normal' }
  })
})

function lineClass(line: FormattedLogLine): string {
  if (line.type === 'start') return 'text-blue-400'
  if (line.type === 'end') return 'text-green-400'
  if (line.type === 'jsonrpc') return 'text-yellow-300'
  if (line.type === 'error') return 'text-red-400'
  return ''
}

// ─── 辅助函数 ──────────────────────────────────────────────────────────────

function statusColor(status: string): string {
  if (status === 'success') return 'green'
  if (status === 'fail') return 'red'
  if (status === 'running') return 'blue'
  return 'default'
}

function statusLabel(status: string): string {
  if (status === 'success') return '成功'
  if (status === 'fail') return '失败'
  if (status === 'running') return '运行中'
  return status
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const m = Math.floor(ms / 60_000)
  const s = ((ms % 60_000) / 1000).toFixed(0)
  return `${m}m${s}s`
}

// ─── 数据加载 ──────────────────────────────────────────────────────────────

async function loadData() {
  loading.value = true
  try {
    const result = await paginateExecuteLogs({
      page: page.value,
      pageSize: pageSize.value,
      keyword: keyword.value || undefined,
    })
    records.value = result.records
    total.value = result.total
  } catch {
    // 静默处理
  } finally {
    loading.value = false
  }
}

function onSearch() {
  page.value = 1
  loadData()
}

function onTableChange(pagination: TablePaginationConfig) {
  page.value = pagination.current ?? 1
  pageSize.value = pagination.pageSize ?? 20
  loadData()
}

// ─── 详情 ──────────────────────────────────────────────────────────────────

async function openDetail(record: WorkspaceHostExecuteLogRow) {
  detailRecord.value = record
  detailLogLines.value = null
  drawerVisible.value = true
  try {
    const detail = await getExecuteLogDetail(record.id)
    detailLogLines.value = detail.logLines
  } catch {
    detailLogLines.value = []
  }
}

function copyLogText() {
  if (!detailLogLines.value) return
  const text = detailLogLines.value
    .map((line) => JSON.stringify(line))
    .join('\n')
  copyText(text)
}

// ─── 删除 ──────────────────────────────────────────────────────────────────

async function handleDelete(record: WorkspaceHostExecuteLogRow) {
  try {
    await deleteExecuteLog(record.id)
    message.success('已删除')
    loadData()
  } catch {
    message.error('删除失败')
  }
}

// ─── 生命周期 ──────────────────────────────────────────────────────────────

onMounted(() => {
  loadData()
  testActionSet('list.refresh', () => loadData())
  testActionSet('list.search', (kw: string) => {
    keyword.value = kw ?? ''
    page.value = 1
    loadData()
  })
})

onUnmounted(() => {
  testActionUnset('list.refresh')
  testActionUnset('list.search')
})
</script>
