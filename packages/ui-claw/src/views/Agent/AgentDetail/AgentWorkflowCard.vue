<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Settings from '~icons/lucide/settings'
import GitBranch from '~icons/lucide/git-branch'
import Eye from '~icons/lucide/eye'
import ExternalLink from '~icons/lucide/external-link'
import Trash2 from '~icons/lucide/trash-2'
import MoreHorizontal from '~icons/lucide/more-horizontal'
import Play from '~icons/lucide/play'
import type { AgentWorkflowSettingRecord } from '../../../api/agentWorkflowSetting'

const props = defineProps<{
  record: AgentWorkflowSettingRecord
  enableLoading?: boolean
}>()

const emit = defineEmits<{
  setting: [record: AgentWorkflowSettingRecord]
  view: [record: AgentWorkflowSettingRecord]
  edit: [record: AgentWorkflowSettingRecord]
  delete: [record: AgentWorkflowSettingRecord]
  testRun: [record: AgentWorkflowSettingRecord]
  toggleEnable: [record: AgentWorkflowSettingRecord, enable: boolean]
}>()

const { t } = useI18n()

const sourceText = computed(() =>
  props.record.source === 'user'
    ? t('claw.agent.workflowSourceUser')
    : t('claw.agent.workflowSourceBuiltin')
)

const paramCount = computed(() => props.record.inputSchema?.length ?? 0)

function handleWorkflowAction(record: AgentWorkflowSettingRecord) {
  if (record.kind === 'agentWorkflow' || record.source === 'user') {
    emit('view', record)
  } else {
    emit('edit', record)
  }
}
</script>

<template>
  <div
    class="flex flex-col gap-3 rounded-lg border border-gray-200 bg-white p-4 hover:border-blue-300 hover:shadow-sm transition-all"
  >
    <div class="flex items-start gap-2">
      <div
        class="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center shrink-0"
      >
        <GitBranch class="w-4 h-4 text-blue-500" aria-hidden="true" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex items-start justify-between gap-2">
          <div class="font-semibold text-gray-800 text-sm truncate">
            {{ record.workflowTitle || record.workflowName }}
          </div>
          <a-tooltip :title="t('claw.agent.workflowEnableTitle')">
            <a-switch
              size="small"
              :checked="record.enable"
              :loading="enableLoading"
              class="shrink-0"
              @click.stop
              @update:checked="emit('toggleEnable', record, $event)"
            />
          </a-tooltip>
        </div>
        <div class="text-xs text-gray-400 font-mono truncate mt-0.5">
          {{ record.workflowName }}
        </div>
      </div>
    </div>

    <div
      v-if="record.workflowDescription"
      class="text-xs text-gray-500 line-clamp-2 min-h-[32px]"
    >
      {{ record.workflowDescription }}
    </div>

    <div class="mt-auto flex items-center justify-between gap-2">
      <div class="flex items-center gap-2 text-xs text-gray-400 min-w-0">
        <a-tag
          class="shrink-0 !text-xs !leading-tight !px-1.5 !py-0"
          :color="record.source === 'builtin' ? 'blue' : 'green'"
        >
          {{ sourceText }}
        </a-tag>
        <span class="truncate">{{
          t('claw.agent.workflowParamCount', { count: paramCount })
        }}</span>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <a-tooltip :title="t('claw.agent.workflowSetting')">
          <a-button
            class="inline-flex items-center"
            @click.stop="emit('setting', record)"
          >
            <Settings class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <a-tooltip
          :title="
            record.kind === 'agentWorkflow' || record.source === 'user'
              ? t('claw.agent.workflowView')
              : t('claw.agent.workflowEditPage')
          "
        >
          <a-button
            class="inline-flex items-center"
            @click.stop="handleWorkflowAction(record)"
          >
            <Eye
              v-if="record.kind === 'agentWorkflow' || record.source === 'user'"
              class="w-4 h-4"
              aria-hidden="true"
            />
            <ExternalLink v-else class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <a-tooltip v-if="record.source === 'user'" :title="t('common.delete')">
          <a-button
            class="inline-flex items-center"
            danger
            @click.stop="emit('delete', record)"
          >
            <Trash2 class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </a-tooltip>
        <a-dropdown :trigger="['click']" placement="bottomRight">
          <a-tooltip :title="t('claw.agent.workflowMoreActions')">
            <a-button class="inline-flex items-center" @click.stop>
              <MoreHorizontal class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </a-tooltip>
          <template #overlay>
            <a-menu>
              <a-menu-item @click="emit('testRun', record)">
                <div class="flex items-center gap-2">
                  <Play class="w-4 h-4" aria-hidden="true" />
                  {{ t('claw.agent.workflowTestRun') }}
                </div>
              </a-menu-item>
            </a-menu>
          </template>
        </a-dropdown>
      </div>
    </div>
  </div>
</template>
