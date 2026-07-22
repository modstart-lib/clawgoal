<script setup lang="ts">
import { ref, computed } from 'vue'
import type { Workflow } from './api/workflow'
import { editWorkflow } from './api/workflow'
import { copyText, generateRandomString } from '@/utils/utils'
import { message } from 'ant-design-vue'
import Copy from '~icons/lucide/copy'
import RefreshCw from '~icons/lucide/refresh-cw'
import { useI18n } from 'vue-i18n'
import { useSiteUrl } from '@/composables/setting'

const { t } = useI18n()
const siteUrlStore = useSiteUrl()

const emit = defineEmits<{
  updated: []
}>()

const visible = ref(false)
const workflow = ref<Workflow | null>(null)
const hookEnable = ref(false)
const hookToken = ref('')
const saving = ref(false)

const baseUrl = computed(() => siteUrlStore.siteUrl.replace(/\/$/, ''))

const hookUrl = computed(() => {
  return `${baseUrl.value}/api/hook/claw/workflow/run/${hookToken.value || '<token>'}`
})

// JSON example for hook response (defined as constant to avoid ICU message parser
// interpreting { and } as placeholders in translations)
const hookReturnExample = JSON.stringify(
  {
    code: 0,
    msg: 'success',
    data: { logId: 1, status: 'running', summary: 'workflow started' },
  },
  null,
  2
)

const hookCurlExample = computed(() => {
  const url = hookUrl.value
  const inputFields = workflow.value?.inputSchema ?? []
  const exampleInputs: Record<string, string> = {}
  for (const f of inputFields) {
    exampleInputs[f.name] = (f as any).defaultValue ?? ''
  }
  const body =
    Object.keys(exampleInputs).length > 0
      ? JSON.stringify({ inputs: exampleInputs }, null, 2)
      : '{}'
  return `curl -X POST "${url}" \\\n  -H "Content-Type: application/json" \\\n  -d '${body}'`
})

function show(record: Workflow) {
  workflow.value = record
  hookEnable.value = record.hookEnable ?? false
  hookToken.value = record.hookToken ?? ''
  visible.value = true
}

defineExpose({ show })

async function autoSave(patch: { hookEnable?: boolean; hookToken?: string }) {
  if (!workflow.value) return
  saving.value = true
  try {
    await editWorkflow({
      id: workflow.value.id,
      hookEnable: patch.hookEnable ?? hookEnable.value,
      hookToken:
        patch.hookToken !== undefined ? patch.hookToken : hookToken.value || '',
    })
    if (patch.hookToken !== undefined) hookToken.value = patch.hookToken
    if (patch.hookEnable !== undefined) hookEnable.value = patch.hookEnable
    emit('updated')
    message.success(t('flow.hookSaved'))
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : t('common.saveFailed')
    message.error(msg)
  } finally {
    saving.value = false
  }
}

async function handleEnableChange(val: boolean) {
  if (val && !hookToken.value) {
    await generateToken()
    return
  }
  await autoSave({ hookEnable: val })
}

async function generateToken() {
  hookToken.value = generateRandomString(32, 'alphanumeric')
  await autoSave({ hookToken: hookToken.value })
}

async function copyHookUrl() {
  await copyText(hookUrl.value, t('flow.hookCopySuccess'))
}

async function copyExample() {
  await copyText(hookCurlExample.value, t('common.copied'))
}

function handleClose() {
  visible.value = false
}
</script>

<template>
  <a-modal
    v-model:open="visible"
    :keyboard="false"
    :mask-closable="false"
    :title="`《${workflow?.title ?? ''}》- ${$t('flow.hookTitle')}`"
    :footer="null"
    width="var(--modal-width-large)"
    :body-style="{ minHeight: 'var(--modal-height-large)' }"
    @cancel="handleClose"
  >
    <div class="py-2">
      <p class="text-sm text-gray-500 mb-4">
        {{ $t('flow.hookDesc') }}
      </p>

      <!-- 启用开关 -->
      <div class="flex items-center gap-3 mb-4">
        <span class="text-sm text-gray-700">{{ $t('flow.hookEnable') }}</span>
        <a-switch
          :checked="hookEnable"
          :loading="saving"
          @change="handleEnableChange"
        />
      </div>

      <template v-if="hookEnable">
        <!-- Token 输入 -->
        <div class="flex items-center gap-2 mb-4">
          <span class="text-sm text-gray-700 shrink-0">{{
            $t('flow.hookTokenLabel')
          }}</span>
          <a-input
            v-model:value="hookToken"
            :placeholder="$t('flow.hookTokenPlaceholder')"
            class="flex-1 font-mono"
          />
          <a-button :loading="saving" @click="generateToken">
            <div class="inline-flex items-center gap-1">
              <RefreshCw class="w-4 h-4" aria-hidden="true" />
              {{ $t('flow.hookGenerate') }}
            </div>
          </a-button>
        </div>

        <!-- Hook URL -->
        <div v-if="hookToken" class="mb-4">
          <p class="text-xs text-gray-400 mb-1">
            {{ $t('flow.hookUrlLabel') }}
          </p>
          <div class="flex items-center gap-2">
            <div
              class="flex-1 bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs font-mono text-gray-600 break-all select-all"
            >
              {{ hookUrl }}
            </div>
            <a-button
              class="inline-flex items-center shrink-0"
              @click="copyHookUrl"
            >
              <Copy class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </div>
        </div>

        <!-- 使用说明 -->
        <div v-if="hookToken" class="bg-gray-100 rounded-lg p-3 mb-4">
          <p class="text-xs font-semibold text-gray-600 mb-2">
            {{ $t('flow.hookUsageTitle') }}
          </p>
          <p class="text-xs text-gray-500 mb-1">
            {{ $t('flow.hookUsageParams') }}
          </p>
          <p class="text-xs text-gray-500 mb-2">
            {{ $t('flow.hookUsageExample') }}
          </p>
          <div class="relative">
            <pre
              class="bg-white border border-gray-200 rounded px-3 py-2 text-xs font-mono text-gray-600 overflow-x-auto whitespace-pre-wrap break-all"
              >{{ hookCurlExample }}</pre
            >
            <a-button
              class="absolute top-1 right-1 inline-flex items-center"
              @click="copyExample"
            >
              <Copy class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </div>
          <!-- 返回结果说明 -->
          <p class="text-xs font-semibold text-gray-600 mt-3 mb-1">
            {{ $t('flow.hookReturnTitle') }}
          </p>
          <pre
            class="bg-white border border-gray-200 rounded px-3 py-2 text-xs font-mono text-gray-600 whitespace-pre-wrap break-all"
            >{{ hookReturnExample }}</pre
          >
          <p class="text-xs text-gray-500 mt-1">
            {{ $t('flow.hookReturnDesc') }}
          </p>
        </div>
      </template>
    </div>
  </a-modal>
</template>
