<script setup lang="ts">
import {
  Clock,
  MoreHorizontal,
  Trash2,
  Workflow as WorkflowIcon,
  Webhook,
} from 'lucide-vue-next'
import type { Workflow } from './api/workflow'
import { deleteWorkflow } from './api/workflow'
import { message } from 'ant-design-vue'
import DatetimeViewer from '@/components/DatetimeViewer.vue'
import { copyText } from '@/utils/utils'
import { useI18n } from 'vue-i18n'
import { useAppEnvComputed } from '@/composables/setting'

const { t } = useI18n()
const { viewMode } = useAppEnvComputed()

const props = defineProps<{ record: Workflow }>()
const emit = defineEmits<{
  edit: [record: Workflow]
  logs: [id: number]
  hook: [record: Workflow]
  refresh: []
}>()

async function onDelete() {
  await deleteWorkflow(props.record.id)
  message.success(t('flow.deleteSuccess'))
  emit('refresh')
}

function copyId() {
  copyText(String(props.record.id), t('flow.copiedId'))
}
</script>

<template>
  <div
    class="group flex cursor-pointer flex-col gap-3 rounded-lg border border-gray-100 bg-white p-4 shadow-sm transition-shadow hover:shadow-md"
    @click="emit('edit', record)"
  >
    <div class="flex min-w-0 items-start gap-3">
      <div
        class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-blue-100 bg-blue-50 text-blue-500"
      >
        <WorkflowIcon class="h-4 w-4" aria-hidden="true" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex min-w-0 items-center gap-2">
          <div class="truncate text-sm font-medium text-gray-900">
            {{ record.title || record.name }}
          </div>
          <a-tag
            class="shrink-0"
            :color="record.source === 'builtin' ? 'blue' : 'green'"
          >
            {{
              record.source === 'builtin'
                ? $t('flow.sourceBuiltin')
                : $t('flow.sourceUser')
            }}
          </a-tag>
        </div>
        <div class="mt-1 truncate text-xs text-gray-500">
          {{ record.description || record.name }}
        </div>
      </div>
    </div>

    <div
      class="flex items-center gap-2 border-t border-gray-50 pt-3 text-xs text-gray-400"
    >
      <a-tooltip :title="$t('flow.copyIdTooltip')">
        <span
          class="font-mono cursor-pointer hover:text-gray-600 bg-gray-50 px-1.5 py-0.5 rounded border border-gray-200 transition-colors shrink-0"
          @click.stop="copyId"
          >#{{ record.id }}</span
        >
      </a-tooltip>
      <div class="min-w-0 flex flex-1 items-center gap-1">
        <Clock class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <DatetimeViewer :value="record.updatedAt" class="truncate" />
      </div>
      <a-button
        v-if="record.id > 0"
        class="inline-flex shrink-0 items-center px-2"
        @click.stop="emit('logs', record.id)"
      >
        <div class="inline-flex items-center gap-1">
          <Clock class="w-4 h-4" aria-hidden="true" />{{ $t('flow.log.title') }}
        </div>
      </a-button>
      <a-dropdown
        v-if="!record.readonly"
        :trigger="['hover']"
        placement="bottomRight"
        @click.stop
      >
        <a-button class="inline-flex items-center px-2">
          <MoreHorizontal class="w-4 h-4 text-gray-500" aria-hidden="true" />
        </a-button>
        <template #overlay>
          <a-menu>
            <a-menu-item
              v-if="viewMode !== 'client'"
              @click="emit('hook', record)"
            >
              <div class="flex items-center gap-2">
                <Webhook class="w-3.5 h-3.5" aria-hidden="true" />
                {{ $t('flow.hookTitle') }}
              </div>
            </a-menu-item>
            <a-menu-item class="!text-red-500" @click="onDelete">
              <div class="flex items-center gap-2">
                <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
                {{ $t('flow.delete') }}
              </div>
            </a-menu-item>
          </a-menu>
        </template>
      </a-dropdown>
    </div>
  </div>
</template>
