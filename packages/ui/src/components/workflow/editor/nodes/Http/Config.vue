<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import Plus from '~icons/lucide/plus'
import Trash2 from '~icons/lucide/trash-2'
import CodeEditor from '@/components/CodeEditor.vue'

const { t } = useI18n()

interface KV {
  name: string
  value: string
}

interface HttpConfig {
  method: string
  url: string
  headers: KV[]
  queryParams: KV[]
  bodyType: string
  body: string
  formParams: KV[]
}

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

const form = ref<HttpConfig>({
  method: 'GET',
  url: '',
  headers: [],
  queryParams: [],
  bodyType: 'json',
  body: '',
  formParams: [],
})

const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const hasBody = computed(() => !['GET', 'HEAD'].includes(form.value.method))

// ── Migration: convert old JSON string format to KV array ──
function migrateKV(value: unknown): KV[] {
  if (!value) return []
  if (Array.isArray(value)) return value
  // Object format: {key: 'value'}
  if (typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value).map(([k, v]) => ({
      name: k,
      value: String(v ?? ''),
    }))
  }
  // String JSON object format: '{"key":"value"}'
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
      /* not JSON, treat as empty */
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

      // Migrate old format: bodyType=form with body as JSON object → formParams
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
      }
    }
  },
  { immediate: true }
)

function update() {
  emit('update:properties', { data: { ...form.value } })
}

// ── KV array helpers ──
function addKV(field: 'headers' | 'queryParams' | 'formParams') {
  form.value[field].push({ name: '', value: '' })
  update()
}

function removeKV(field: 'headers' | 'queryParams' | 'formParams', i: number) {
  form.value[field].splice(i, 1)
  update()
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

        <!-- JSON Body -->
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

        <!-- Text Body -->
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

        <!-- Form Body (x-www-form-urlencoded) -->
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
  </div>
</template>
