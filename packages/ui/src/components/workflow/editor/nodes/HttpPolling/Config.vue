<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Plus from '~icons/lucide/plus'
import Trash2 from '~icons/lucide/trash-2'
import { Wand2 } from 'lucide-vue-next'
import { message } from 'ant-design-vue'
import CodeEditor from '@/components/CodeEditor.vue'
import { formatJavaScript } from '../JsRunner/format'

const { t } = useI18n()

interface KV {
  name: string
  value: string
}

interface HttpPollingConfig {
  method: string
  url: string
  headers: KV[]
  queryParams: KV[]
  bodyType: string
  body: string
  formParams: KV[]
  interval: number
  maxRetries: number
  conditionCode: string
}

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const form = ref<HttpPollingConfig>({
  method: 'GET',
  url: '',
  headers: [],
  queryParams: [],
  bodyType: 'json',
  body: '',
  formParams: [],
  interval: 3000,
  maxRetries: 30,
  conditionCode: `/**
 * 轮询终止条件 - JS 匿名函数
 *
 * 支持以下三种写法：
 *
 * ① 匿名函数（推荐）：多行逻辑，灵活性最高
 *    function(ctx) { return ctx.body?.status === 'done'; }
 *
 * ② 纯表达式（简洁）：单行判断
 *    ctx.body?.status === 'done'
 *
 * ③ 异步函数：支持 await
 *    async function(ctx) { const res = await fetch(...); return res.ok; }
 *
 * ctx 对象属性：
 *   ctx.body    - HTTP 响应体（已解析的 JSON 或文本）
 *   ctx.status  - HTTP 状态码（如 200）
 *   ctx.headers  - HTTP 响应头（键值对对象）
 *   ctx.attempt - 当前是第几次轮询（从 1 开始）
 */
function(ctx) {
  // 在此编写你的终止条件逻辑
  // 返回 true  → 停止轮询，继续执行后续节点
  // 返回 false → 继续下一次轮询
  return ctx.body?.status === 'done';
}`,
})

const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const hasBody = computed(() => !['GET', 'HEAD'].includes(form.value.method))

// Migration: convert old JSON string format to KV array
function migrateKV(value: unknown): KV[] {
  if (!value) return []
  if (Array.isArray(value)) return value
  if (typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value).map(([k, v]) => ({
      name: k,
      value: String(v ?? ''),
    }))
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return []
    try {
      const obj = JSON.parse(trimmed)
      if (typeof obj === 'object' && !Array.isArray(obj)) {
        return Object.entries(obj).map(([k, v]) => ({
          name: k,
          value: String(v ?? ''),
        }))
      }
    } catch {
      /* not JSON */
    }
  }
  return []
}

watch(
  () => props.properties?.data,
  (d) => {
    if (d) {
      const migratedHeaders = migrateKV(d.headers)
      const migratedQueryParams = migrateKV(d.queryParams)
      let bodyType = d.bodyType || 'json'
      let body = d.body || ''
      let formParams = migrateKV(d.formParams)

      if (bodyType === 'form' && d.body && !d.formParams) {
        const parsed = migrateKV(d.body)
        if (parsed.length > 0) {
          formParams = parsed
          body = ''
        }
      }

      form.value = {
        method: d.method || 'GET',
        url: d.url || '',
        headers: migratedHeaders,
        queryParams: migratedQueryParams,
        bodyType,
        body,
        formParams,
        interval: d.interval ?? 3000,
        maxRetries: d.maxRetries ?? 30,
        conditionCode: d.conditionCode || '',
      }
    }
  },
  { immediate: true }
)

function update() {
  emit('update:properties', { data: { ...form.value } })
}

function addKV(field: 'headers' | 'queryParams' | 'formParams') {
  form.value[field].push({ name: '', value: '' })
  update()
}

function removeKV(field: 'headers' | 'queryParams' | 'formParams', i: number) {
  form.value[field].splice(i, 1)
  update()
}

function handleFormat() {
  const formatted = formatJavaScript(form.value.conditionCode)
  if (formatted !== form.value.conditionCode) {
    form.value.conditionCode = formatted
    update()
    message.success(t('workflowEditor.jsFormatted'))
  }
}
</script>

<template>
  <div class="p-3 space-y-3">
    <!-- Method -->
    <div>
      <div class="text-xs text-gray-500 mb-1">
        {{ t('workflowEditor.httpMethod') }}
      </div>
      <a-select
        v-model:value="form.method"
        style="width: 100%"
        @change="update"
      >
        <a-select-option v-for="m in methods" :key="m" :value="m">{{
          m
        }}</a-select-option>
      </a-select>
    </div>

    <!-- URL -->
    <div>
      <div class="text-xs text-gray-500 mb-1">URL</div>
      <a-input
        v-model:value="form.url"
        placeholder="https://example.com/api"
        class="font-mono"
        @change="update"
      />
    </div>

    <!-- Query Params -->
    <div
      class="space-y-2 p-3 bg-primary-50/50 dark:bg-primary-900/10 rounded-xl border border-gray-200 dark:border-gray-700"
    >
      <div class="flex items-center justify-between">
        <span class="text-xs text-gray-500 font-medium">{{
          t('workflowEditor.httpQueryParams')
        }}</span>
        <a-button
          type="primary"
          size="small"
          ghost
          @click="addKV('queryParams')"
        >
          <div class="inline-flex items-center gap-1">
            <Plus class="w-3.5 h-3.5" aria-hidden="true" />
            {{ t('workflowEditor.httpAddParam') }}
          </div>
        </a-button>
      </div>
      <div
        v-for="(p, i) in form.queryParams"
        :key="i"
        class="flex gap-2 items-center"
      >
        <a-input
          v-model:value="p.name"
          :placeholder="t('workflowEditor.httpParamName')"
          class="font-mono flex-1"
          size="small"
          @change="update"
        />
        <a-input
          v-model:value="p.value"
          :placeholder="t('workflowEditor.httpParamValue')"
          class="font-mono flex-1"
          size="small"
          @change="update"
        />
        <a-button
          class="inline-flex items-center shrink-0"
          size="small"
          danger
          @click="removeKV('queryParams', i)"
        >
          <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
        </a-button>
      </div>
    </div>

    <!-- Headers -->
    <div
      class="space-y-2 p-3 bg-primary-50/50 dark:bg-primary-900/10 rounded-xl border border-gray-200 dark:border-gray-700"
    >
      <div class="flex items-center justify-between">
        <span class="text-xs text-gray-500 font-medium">{{
          t('workflowEditor.httpHeaders')
        }}</span>
        <a-button type="primary" size="small" ghost @click="addKV('headers')">
          <div class="inline-flex items-center gap-1">
            <Plus class="w-3.5 h-3.5" aria-hidden="true" />
            {{ t('httpBuilder.addHeader') }}
          </div>
        </a-button>
      </div>
      <div
        v-for="(h, i) in form.headers"
        :key="i"
        class="flex gap-2 items-center"
      >
        <a-input
          v-model:value="h.name"
          :placeholder="t('httpBuilder.headerName')"
          class="font-mono"
          size="small"
          @change="update"
        />
        <a-input
          v-model:value="h.value"
          :placeholder="t('httpBuilder.headerValue')"
          class="font-mono flex-1"
          size="small"
          @change="update"
        />
        <a-button
          class="inline-flex items-center shrink-0"
          size="small"
          danger
          @click="removeKV('headers', i)"
        >
          <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
        </a-button>
      </div>
    </div>

    <!-- Body (only for non-GET methods) -->
    <template v-if="hasBody">
      <div>
        <div class="text-xs text-gray-500 mb-1">
          {{ t('workflowEditor.httpBodyType') }}
        </div>
        <a-select
          v-model:value="form.bodyType"
          style="width: 100%"
          class="mb-2"
          @change="update"
        >
          <a-select-option value="json">JSON</a-select-option>
          <a-select-option value="text">{{
            t('workflowEditor.httpBodyTypeText')
          }}</a-select-option>
          <a-select-option value="form">{{
            t('workflowEditor.httpBodyTypeForm')
          }}</a-select-option>
        </a-select>

        <template v-if="form.bodyType === 'json'">
          <div class="text-xs text-gray-500 mb-1">Body</div>
          <CodeEditor
            v-model:value="form.body"
            language="json"
            placeholder='{"key":"value"}'
            auto-height
            @update:model-value="update"
          />
        </template>

        <template v-else-if="form.bodyType === 'text'">
          <div class="text-xs text-gray-500 mb-1">Body</div>
          <a-textarea
            v-model:value="form.body"
            :rows="4"
            placeholder="Text body content"
            class="font-mono"
            @change="update"
          />
        </template>

        <template v-else>
          <div
            class="space-y-2 p-3 bg-primary-50/50 dark:bg-primary-900/10 rounded-xl border border-gray-200 dark:border-gray-700"
          >
            <div class="flex items-center justify-between">
              <span class="text-xs text-gray-500 font-medium">{{
                t('httpBuilder.formParams')
              }}</span>
              <a-button
                type="primary"
                size="small"
                ghost
                @click="addKV('formParams')"
              >
                <div class="inline-flex items-center gap-1">
                  <Plus class="w-3.5 h-3.5" aria-hidden="true" />
                  {{ t('httpBuilder.addFormParam') }}
                </div>
              </a-button>
            </div>
            <div
              v-for="(fp, i) in form.formParams"
              :key="i"
              class="flex gap-2 items-center"
            >
              <a-input
                v-model:value="fp.name"
                :placeholder="t('workflowEditor.httpParamName')"
                class="font-mono"
                size="small"
                @change="update"
              />
              <a-input
                v-model:value="fp.value"
                :placeholder="t('workflowEditor.httpParamValue')"
                class="font-mono flex-1"
                size="small"
                @change="update"
              />
              <a-button
                class="inline-flex items-center shrink-0"
                size="small"
                danger
                @click="removeKV('formParams', i)"
              >
                <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
              </a-button>
            </div>
          </div>
        </template>
      </div>
    </template>

    <!-- Polling Config Section -->
    <div
      class="space-y-3 p-3 bg-purple-50/50 dark:bg-purple-900/10 rounded-xl border border-purple-200 dark:border-purple-700"
    >
      <div class="text-xs text-gray-500 font-medium">
        {{ t('workflowEditor.pollingConfig') }}
      </div>

      <!-- Interval -->
      <div>
        <div class="text-xs text-gray-500 mb-1">
          {{ t('workflowEditor.pollingInterval') }} (ms)
        </div>
        <a-input-number
          v-model:value="form.interval"
          :min="100"
          :max="60000"
          :step="500"
          style="width: 100%"
          @change="update"
        />
      </div>

      <!-- Max Retries -->
      <div>
        <div class="text-xs text-gray-500 mb-1">
          {{ t('workflowEditor.pollingMaxRetries') }}
        </div>
        <a-input-number
          v-model:value="form.maxRetries"
          :min="1"
          :max="300"
          :step="1"
          style="width: 100%"
          @change="update"
        />
      </div>

      <!-- Condition Code (JS anonymous function) -->
      <div>
        <div class="flex items-center justify-between mb-1">
          <div class="text-xs text-gray-500">
            {{ t('workflowEditor.pollingCondition') }}
          </div>
          <a-tooltip :title="t('workflowEditor.jsFormatTooltip')">
            <a-button
              type="text"
              class="inline-flex items-center justify-center !px-1.5 !text-blue-500 hover:!bg-blue-50"
              @click="handleFormat"
            >
              <div class="inline-flex items-center gap-1">
                <Wand2 class="w-4 h-4" aria-hidden="true" />
                <span class="text-xs">{{ t('workflowEditor.jsFormat') }}</span>
              </div>
            </a-button>
          </a-tooltip>
        </div>
        <div class="text-[11px] text-gray-400 mb-1.5 leading-relaxed">
          {{ t('workflowEditor.pollingConditionHint') }}
        </div>
        <CodeEditor
          v-model="form.conditionCode"
          language="javascript"
          :placeholder="t('workflowEditor.pollingConditionPlaceholder')"
          auto-height
          @update:model-value="update"
        />
      </div>
    </div>
  </div>
</template>
