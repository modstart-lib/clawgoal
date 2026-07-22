<script setup lang="ts">
import Plus from '~icons/lucide/plus'
import Trash2 from '~icons/lucide/trash-2'
import CodeEditor from './CodeEditor.vue'

interface KV {
  name: string
  value: string
}

interface HttpData {
  url: string
  method: string
  requestType: 'json' | 'form' | 'text'
  body: string
  formParams: KV[]
  headers: KV[]
  queryParams: KV[]
}

const props = defineProps<{ modelValue: HttpData }>()
const emit = defineEmits<{ 'update:modelValue': [value: HttpData] }>()

function set(patch: Partial<HttpData>) {
  emit('update:modelValue', { ...props.modelValue, ...patch })
}

// Headers
function addHeader() {
  set({
    headers: [...(props.modelValue.headers || []), { name: '', value: '' }],
  })
}
function removeHeader(i: number) {
  set({ headers: props.modelValue.headers.filter((_, idx) => idx !== i) })
}
function updateHeader(i: number, field: 'name' | 'value', val: string) {
  set({
    headers: props.modelValue.headers.map((h, idx) =>
      idx === i ? { ...h, [field]: val } : h
    ),
  })
}

// Query Params
function addQueryParam() {
  set({
    queryParams: [
      ...(props.modelValue.queryParams || []),
      { name: '', value: '' },
    ],
  })
}
function removeQueryParam(i: number) {
  set({
    queryParams: props.modelValue.queryParams.filter((_, idx) => idx !== i),
  })
}
function updateQueryParam(i: number, field: 'name' | 'value', val: string) {
  set({
    queryParams: props.modelValue.queryParams.map((p, idx) =>
      idx === i ? { ...p, [field]: val } : p
    ),
  })
}

// Form params
function addFormParam() {
  set({
    formParams: [
      ...(props.modelValue.formParams || []),
      { name: '', value: '' },
    ],
  })
}
function removeFormParam(i: number) {
  set({ formParams: props.modelValue.formParams.filter((_, idx) => idx !== i) })
}
function updateFormParam(i: number, field: 'name' | 'value', val: string) {
  set({
    formParams: props.modelValue.formParams.map((p, idx) =>
      idx === i ? { ...p, [field]: val } : p
    ),
  })
}
</script>

<template>
  <div class="space-y-3">
    <!-- URL + Method -->
    <div class="flex gap-2">
      <a-select
        :value="modelValue.method || 'GET'"
        class="w-24"
        @change="(v: any) => set({ method: v })"
      >
        <a-select-option value="GET">GET</a-select-option>
        <a-select-option value="POST">POST</a-select-option>
        <a-select-option value="PUT">PUT</a-select-option>
        <a-select-option value="DELETE">DELETE</a-select-option>
        <a-select-option value="PATCH">PATCH</a-select-option>
      </a-select>
      <a-input
        :value="modelValue.url"
        placeholder="https://example.com/api"
        class="flex-1 font-mono"
        @change="set({ url: ($event.target as HTMLInputElement)?.value ?? '' })"
      />
    </div>

    <!-- Query Params -->
    <div
      class="space-y-3 p-4 bg-primary-50/50 dark:bg-primary-900/10 rounded-xl border border-gray-200 dark:border-gray-700 backdrop-blur-md"
    >
      <div class="flex items-center justify-between">
        <span
          class="text-[11px] font-bold uppercase tracking-wider text-primary-500/80 dark:text-primary-400/80"
          >{{ $t('httpBuilder.queryParams') || 'Query Params' }}</span
        >
        <a-button type="primary" size="small" ghost @click="addQueryParam">
          <div class="inline-flex items-center gap-1">
            <Plus class="w-3.5 h-3.5" aria-hidden="true" />
            {{ $t('httpBuilder.addQueryParam') || 'Add Param' }}
          </div>
        </a-button>
      </div>
      <div
        v-for="(qp, i) in modelValue.queryParams || []"
        :key="i"
        class="flex gap-3 items-center"
      >
        <a-input
          :value="qp.name"
          :placeholder="$t('httpBuilder.paramName') || 'name'"
          class="font-mono bg-white/80 dark:bg-gray-900/50"
          @change="
            updateQueryParam(
              i,
              'name',
              ($event.target as HTMLInputElement)?.value ?? ''
            )
          "
        />
        <a-input
          :value="qp.value"
          :placeholder="$t('httpBuilder.paramValue') || 'value'"
          class="font-mono bg-white/80 dark:bg-gray-900/50 flex-1"
          @change="
            updateQueryParam(
              i,
              'value',
              ($event.target as HTMLInputElement)?.value ?? ''
            )
          "
        />
        <a-button
          class="inline-flex items-center shrink-0 border-red-200 hover:border-red-400 hover:bg-red-50 text-red-500 transition-colors"
          danger
          @click="removeQueryParam(i)"
        >
          <Trash2 class="w-4 h-4" aria-hidden="true" />
        </a-button>
      </div>
    </div>

    <!-- Headers -->
    <div
      class="space-y-3 p-4 bg-primary-50/50 dark:bg-primary-900/10 rounded-xl border border-gray-200 dark:border-gray-700 backdrop-blur-md"
    >
      <div class="flex items-center justify-between">
        <span
          class="text-[11px] font-bold uppercase tracking-wider text-primary-500/80 dark:text-primary-400/80"
          >{{ $t('httpBuilder.requestHeaders') }}</span
        >
        <a-button type="primary" size="small" ghost @click="addHeader">
          <div class="inline-flex items-center gap-1">
            <Plus class="w-3.5 h-3.5" aria-hidden="true" />
            {{ $t('httpBuilder.addHeader') }}
          </div>
        </a-button>
      </div>
      <div
        v-for="(h, i) in modelValue.headers || []"
        :key="i"
        class="flex gap-3 items-center"
      >
        <a-input
          :value="h.name"
          :placeholder="$t('httpBuilder.headerName')"
          class="font-mono bg-white/80 dark:bg-gray-900/50"
          @change="
            updateHeader(
              i,
              'name',
              ($event.target as HTMLInputElement)?.value ?? ''
            )
          "
        />
        <a-input
          :value="h.value"
          :placeholder="$t('httpBuilder.headerValue')"
          class="font-mono bg-white/80 dark:bg-gray-900/50 flex-1"
          @change="
            updateHeader(
              i,
              'value',
              ($event.target as HTMLInputElement)?.value ?? ''
            )
          "
        />
        <a-button
          class="inline-flex items-center shrink-0 border-red-200 hover:border-red-400 hover:bg-red-50 text-red-500 transition-colors"
          danger
          @click="removeHeader(i)"
        >
          <Trash2 class="w-4 h-4" aria-hidden="true" />
        </a-button>
      </div>
    </div>

    <!-- Request Type -->
    <div class="flex items-center gap-2">
      <span
        class="text-sm text-primary-600/80 dark:text-primary-400/80 font-medium"
        >{{ $t('httpBuilder.requestType') }}</span
      >
      <a-select
        :value="modelValue.requestType || 'json'"
        class="w-24"
        @change="(v: any) => set({ requestType: v })"
      >
        <a-select-option value="json">JSON</a-select-option>
        <a-select-option value="text">Text</a-select-option>
        <a-select-option value="form">{{
          $t('httpBuilder.requestTypeForm')
        }}</a-select-option>
      </a-select>
    </div>

    <!-- Form Params -->
    <template v-if="modelValue.requestType === 'form'">
      <div
        class="space-y-3 p-4 bg-primary-50/50 dark:bg-primary-900/10 rounded-xl border border-gray-200 dark:border-gray-700 backdrop-blur-md"
      >
        <div class="flex items-center justify-between">
          <div
            class="text-[11px] font-bold uppercase tracking-wider text-primary-500/80 dark:text-primary-400/80"
          >
            {{ $t('httpBuilder.formParams') }}
          </div>
          <a-button type="primary" size="small" ghost @click="addFormParam">
            <div class="inline-flex items-center gap-1">
              <Plus class="w-3.5 h-3.5" aria-hidden="true" />
              {{ $t('httpBuilder.addFormParam') }}
            </div>
          </a-button>
        </div>
        <div
          v-for="(fp, i) in modelValue.formParams || []"
          :key="i"
          class="flex gap-3 items-center"
        >
          <a-input
            :value="fp.name"
            placeholder="name"
            class="font-mono bg-white/80 dark:bg-gray-900/50"
            @change="
              updateFormParam(
                i,
                'name',
                ($event.target as HTMLInputElement)?.value ?? ''
              )
            "
          />
          <a-input
            :value="fp.value"
            placeholder="value"
            class="font-mono bg-white/80 dark:bg-gray-900/50 flex-1"
            @change="
              updateFormParam(
                i,
                'value',
                ($event.target as HTMLInputElement)?.value ?? ''
              )
            "
          />
          <a-button
            class="inline-flex items-center shrink-0 border-red-200 hover:border-red-400 hover:bg-red-50 text-red-500 transition-colors"
            danger
            @click="removeFormParam(i)"
          >
            <Trash2 class="w-4 h-4" aria-hidden="true" />
          </a-button>
        </div>
      </div>
    </template>

    <!-- JSON Body -->
    <template v-else-if="modelValue.requestType === 'json'">
      <div
        class="text-[11px] font-bold uppercase tracking-wider text-primary-500/80 dark:text-primary-400/80 mb-1 px-1"
      >
        {{ $t('httpBuilder.requestBody') }}
      </div>
      <CodeEditor
        :model-value="modelValue.body"
        language="json"
        height="120px"
        placeholder='{"key":"${VALUE}"}'
        @update:model-value="set({ body: $event })"
      />
    </template>

    <!-- Text Body -->
    <template v-else>
      <div
        class="text-[11px] font-bold uppercase tracking-wider text-primary-500/80 dark:text-primary-400/80 mb-1 px-1"
      >
        {{ $t('httpBuilder.requestBody') }}
      </div>
      <a-textarea
        :value="modelValue.body"
        :rows="4"
        placeholder="Text body content"
        class="font-mono"
        @change="
          set({ body: ($event.target as HTMLTextAreaElement)?.value ?? '' })
        "
      />
    </template>
  </div>
</template>
