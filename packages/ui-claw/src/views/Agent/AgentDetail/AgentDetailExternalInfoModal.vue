<script setup lang="ts">
import { getChatSessionData } from '@/claw/api/agentSession'
import type { Agent } from '@/types'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  open: boolean
  agent: Agent | null
  sessionId: number
}>()

const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const { t } = useI18n()

const loading = ref(false)
const sessionData = ref<Record<string, unknown>>({})

const externalSession = computed(() => {
  const value = sessionData.value['_externalAgent']
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, unknown>
})

const config = computed(() => props.agent?.externalConfig ?? null)

function text(value: unknown): string {
  if (value === undefined || value === null || value === '') return '-'
  return String(value)
}

async function loadData() {
  sessionData.value = {}
  if (!props.open || props.sessionId <= 0) return
  loading.value = true
  try {
    sessionData.value = await getChatSessionData(props.sessionId)
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.open, props.sessionId],
  () => {
    void loadData()
  },
  { immediate: true }
)
</script>

<template>
  <a-modal
    :open="open"
    :title="t('claw.agent.externalInfoTitle')"
    width="var(--modal-width-default)"
    :footer="null"
    destroy-on-close
    @update:open="emit('update:open', $event)"
  >
    <a-spin :spinning="loading">
      <div data-testid="external-agent-info-modal" class="space-y-5">
        <div>
          <div class="text-sm font-semibold text-gray-700 mb-3">
            {{ t('claw.agent.externalInfoConfigTitle') }}
          </div>
          <a-descriptions size="small" bordered :column="1">
            <a-descriptions-item :label="t('claw.agent.externalWorkspaceHost')">
              {{ text(config?.workspaceHostId) }}
            </a-descriptions-item>
            <a-descriptions-item :label="t('claw.agent.externalAiExecutor')">
              <span data-testid="external-agent-info-tool">
                {{ text(config?.aiExecutorName) }}
              </span>
            </a-descriptions-item>
            <a-descriptions-item :label="t('claw.agent.externalWorkdir')">
              <span class="break-all">{{ text(config?.workdir) }}</span>
            </a-descriptions-item>
            <a-descriptions-item :label="t('claw.agent.externalDefaultModel')">
              {{ text(config?.defaultModel) }}
            </a-descriptions-item>
          </a-descriptions>
        </div>

        <div>
          <div class="text-sm font-semibold text-gray-700 mb-3">
            {{ t('claw.agent.externalInfoSessionTitle') }}
          </div>
          <a-descriptions size="small" bordered :column="1">
            <a-descriptions-item :label="t('claw.agent.externalInfoSessionId')">
              <span data-testid="external-agent-info-session">
                {{ text(sessionId > 0 ? sessionId : '') }}
              </span>
            </a-descriptions-item>
            <a-descriptions-item
              :label="t('claw.agent.externalInfoToolSessionId')"
            >
              {{ text(externalSession.aiExecutorSessionId) }}
            </a-descriptions-item>
            <a-descriptions-item
              :label="t('claw.agent.externalInfoLinkedAgentTool')"
            >
              {{ text(externalSession.aiExecutorName) }}
            </a-descriptions-item>
          </a-descriptions>
        </div>
      </div>
    </a-spin>
  </a-modal>
</template>
