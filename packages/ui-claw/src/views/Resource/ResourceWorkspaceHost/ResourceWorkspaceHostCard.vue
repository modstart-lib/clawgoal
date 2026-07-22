<template>
  <div
    class="group flex min-h-[250px] flex-col rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition-all duration-200 hover:shadow-md dark:border-gray-700 dark:bg-gray-800"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="flex items-center gap-3 min-w-0 flex-1">
        <IconImageViewer
          v-if="connector.icon"
          :icon="connector.icon.icon"
          :color="connector.icon.color"
          :size="44"
        />
        <div
          v-else
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-green-500 text-white"
        >
          <Server class="w-5 h-5" aria-hidden="true" />
        </div>
        <div class="min-w-0 flex-1">
          <div
            class="truncate text-base font-bold text-gray-900 dark:text-gray-100"
          >
            {{ connector.title }}
          </div>
          <a-tag v-if="isLocal" color="processing" class="mt-1 !mr-0">
            {{ t('claw.resource.localLabel') }}
          </a-tag>
        </div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <span
          class="w-1.5 h-1.5 rounded-full"
          :class="
            connector.status === 'online'
              ? 'bg-green-500'
              : 'bg-gray-300 dark:bg-gray-600'
          "
        ></span>
        <span
          class="text-xs"
          :class="
            connector.status === 'online'
              ? 'text-green-600 dark:text-green-400'
              : 'text-gray-500 dark:text-gray-400'
          "
        >
          {{
            connector.status === 'online'
              ? $t('claw.resource.online')
              : $t('claw.resource.offline')
          }}
        </span>
      </div>
    </div>

    <div
      class="mt-4 rounded-lg bg-gray-50 px-3 py-2.5 text-xs dark:bg-gray-900/40"
    >
      <!-- 系统摘要：平台 / 架构 / 主机名 / CPU -->
      <div class="flex items-start gap-1.5">
        <Monitor
          class="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400"
          aria-hidden="true"
        />
        <div
          class="min-w-0 flex-1 leading-relaxed text-gray-600 dark:text-gray-400"
        >
          <span class="truncate">{{ systemSummary }}</span>
        </div>
      </div>

      <!-- 内存 -->
      <template v-if="memoryInfo">
        <div
          class="mt-2 flex items-center justify-between text-gray-500 dark:text-gray-400"
        >
          <span>{{ memoryInfo.label }}</span>
          <span
            class="font-medium tabular-nums text-gray-700 dark:text-gray-300"
            >{{ memoryInfo.percent }}%</span
          >
        </div>
        <div class="mt-1 h-1.5 rounded-full bg-gray-200 dark:bg-gray-700">
          <div
            class="h-1.5 rounded-full transition-all duration-500"
            :class="
              memoryInfo.percent > 80
                ? 'bg-red-500'
                : memoryInfo.percent > 60
                  ? 'bg-amber-500'
                  : 'bg-green-500'
            "
            :style="{ width: Math.min(memoryInfo.percent, 100) + '%' }"
          ></div>
        </div>
      </template>

      <!-- 磁盘 -->
      <template v-if="diskInfo">
        <div
          class="mt-2 flex items-center justify-between text-gray-500 dark:text-gray-400"
        >
          <span>{{ diskInfo.label }}</span>
          <span
            class="font-medium tabular-nums text-gray-700 dark:text-gray-300"
            >{{ diskInfo.percent }}%</span
          >
        </div>
        <div class="mt-1 h-1.5 rounded-full bg-gray-200 dark:bg-gray-700">
          <div
            class="h-1.5 rounded-full transition-all duration-500"
            :class="
              diskInfo.percent > 80
                ? 'bg-red-500'
                : diskInfo.percent > 60
                  ? 'bg-amber-500'
                  : 'bg-blue-500'
            "
            :style="{ width: Math.min(diskInfo.percent, 100) + '%' }"
          ></div>
        </div>
      </template>
    </div>

    <div class="mt-4 flex-1 overflow-hidden">
      <div
        v-if="connector.aiExecutors && connector.aiExecutors.length > 0"
        class="flex flex-wrap gap-2"
      >
        <span
          v-for="aiExecutor in connector.aiExecutors"
          :key="aiExecutor.name"
          class="inline-flex cursor-pointer items-center gap-1 rounded bg-primary-50 px-2 py-1 text-xs text-primary-600 transition-colors hover:bg-primary-100 dark:bg-primary-900/30 dark:text-primary-300"
          :class="
            aiExecutor.enable === false
              ? '!bg-gray-100 !text-gray-400 dark:!bg-gray-700 dark:!text-gray-500'
              : ''
          "
          @click.stop="emit('open-ai-executors', connector.id)"
        >
          <IDEIcon :name="aiExecutor.name" :size="12" class="shrink-0" />
          {{ aiExecutor.title }}
        </span>
      </div>
      <div v-else-if="connector.status === 'online'">
        <p class="text-xs text-gray-400 dark:text-gray-500">
          {{ $t('claw.resource.noAiExecutors') }}
        </p>
      </div>
    </div>

    <div class="mt-4 flex items-center justify-between text-xs">
      <div class="flex items-center gap-2 overflow-hidden flex-1 mr-2">
        <a-tooltip v-if="!isLocal" :title="t('claw.common.copyIdTooltip')">
          <span
            class="font-mono text-gray-400 transition-colors hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
            @click.stop="copyId"
            >#{{ connector.id }}</span
          >
        </a-tooltip>
        <span v-else class="font-mono text-gray-400 dark:text-gray-500">
          {{ $t('claw.resource.localLabel') }}
        </span>
        <span
          v-if="connector.active_at"
          class="truncate text-gray-400 dark:text-gray-500"
        >
          <DatetimeViewer :value="connector.active_at" format="short" />
        </span>
      </div>

      <div class="flex items-center justify-end shrink-0 gap-1.5">
        <a-tooltip :title="t('claw.resource.aiExecutorTooltip')">
          <a-button
            type="text"
            class="inline-flex items-center"
            @click.stop="emit('open-ai-executors', connector.id)"
          >
            <Settings class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <a-tooltip v-if="!isLocal" :title="t('claw.resource.copyUrl')">
          <a-button
            type="text"
            class="inline-flex items-center"
            @click.stop="emit('copy-url', connector.token)"
          >
            <Copy class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <a-dropdown
          v-if="!isLocal"
          :trigger="['hover']"
          placement="bottomRight"
        >
          <a-button type="text" class="inline-flex items-center" @click.stop>
            <MoreHorizontal class="w-4 h-4 text-gray-500" aria-hidden="true" />
          </a-button>
          <template #overlay>
            <a-menu>
              <a-menu-item @click="emit('reset-token', connector.id)">
                <div class="flex items-center gap-2">
                  <RotateCcw class="w-3.5 h-3.5" aria-hidden="true" />
                  {{ $t('claw.resource.resetTokenBtn') }}
                </div>
              </a-menu-item>
              <a-menu-item @click="emit('edit', connector.id)">
                <div class="flex items-center gap-2">
                  <Pencil class="w-3.5 h-3.5" aria-hidden="true" />
                  {{ $t('claw.resource.editBtn') }}
                </div>
              </a-menu-item>
              <a-menu-item
                class="!text-red-500"
                @click="emit('delete', connector.id)"
              >
                <div class="flex items-center gap-2">
                  <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
                  {{ $t('claw.resource.deleteBtn') }}
                </div>
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type {
  WorkspaceHostRow,
  WorkspaceHostSystemStats,
} from '@/claw/api/workspaceHost'
import DatetimeViewer from '@/components/DatetimeViewer.vue'
import IDEIcon from '@/components/IDEIcon.vue'
import IconImageViewer from '../../../../../ui/src/components/IconImageViewer.vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { copyText } from '@/utils/utils'
import Copy from '~icons/lucide/copy'
import Monitor from '~icons/lucide/monitor'
import MoreHorizontal from '~icons/lucide/more-horizontal'
import Pencil from '~icons/lucide/pencil'
import RotateCcw from '~icons/lucide/rotate-ccw'
import Server from '~icons/lucide/server'
import Settings from '~icons/lucide/settings'
import Trash2 from '~icons/lucide/trash-2'

const { t } = useI18n()
const props = defineProps<{ connector: WorkspaceHostRow }>()

const LOCAL_WORKSPACE_HOST_ID = -1
const isLocal = computed(() => props.connector.id === LOCAL_WORKSPACE_HOST_ID)
const stats = computed<WorkspaceHostSystemStats | null>(
  () => props.connector.systemStats ?? null
)

/** 格式化字节为可读的 GB 字符串，保留 1 位小数 */
function formatGB(bytes: number | undefined | null): string {
  if (bytes == null || bytes <= 0) return '0.0'
  return (bytes / 1024 / 1024 / 1024).toFixed(1)
}

const systemSummary = computed(() => {
  const platform = props.connector.os_platform || '-'
  const arch = props.connector.os_arch || '-'
  const hostname = stats.value?.hostname || '-'
  const cpuModel = stats.value?.cpuModel
  const cpuCount = stats.value?.cpuCount
  if (cpuModel && cpuCount) {
    return `${platform} / ${arch} / ${hostname} / ${cpuModel} × ${cpuCount}`
  }
  return `${platform} / ${arch} / ${hostname}`
})

interface MemDiskInfo {
  label: string
  used: string
  total: string
  percent: number
}

const memoryInfo = computed<MemDiskInfo | null>(() => {
  const s = stats.value
  if (!s?.memoryTotal || !s?.memoryUsed) return null
  const percent = Math.round((s.memoryUsed / s.memoryTotal) * 100)
  return {
    label: `${t('claw.resource.memoryLabel')} ${formatGB(s.memoryUsed)} GB / ${formatGB(s.memoryTotal)} GB`,
    used: formatGB(s.memoryUsed),
    total: formatGB(s.memoryTotal),
    percent: Math.min(percent, 100),
  }
})

const diskInfo = computed<MemDiskInfo | null>(() => {
  const s = stats.value
  if (!s?.diskTotal || !s?.diskUsed) return null
  const percent = Math.round((s.diskUsed / s.diskTotal) * 100)
  return {
    label: `${t('claw.resource.diskLabel')} ${formatGB(s.diskUsed)} GB / ${formatGB(s.diskTotal)} GB`,
    used: formatGB(s.diskUsed),
    total: formatGB(s.diskTotal),
    percent: Math.min(percent, 100),
  }
})

function copyId() {
  copyText(String(props.connector.id), t('claw.resource.idCopied'))
}

const emit = defineEmits<{
  (e: 'copy-url', token: string): void
  (e: 'edit', id: number): void
  (e: 'delete', id: number): void
  (e: 'reset-token', id: number): void
  (e: 'open-ai-executors', id: number): void
}>()
</script>
