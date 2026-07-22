<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { message } from 'ant-design-vue'
import { useI18n } from 'vue-i18n'
import ConfigModelSelector from '@/views/Config/ConfigModelSelector.vue'
import Save from '~icons/lucide/save'
import {
  editPlatformRouterConfig,
  getPlatformRouterConfig,
  type PlatformRouterConfig,
} from '../../api/config'

const { t } = useI18n()

const modelName = computed({
  get: () => String(form.value.model.name ?? ''),
  set: (val: string) => {
    form.value.model.name = val
  },
})

const loading = ref(false)
const saving = ref(false)
const form = ref<PlatformRouterConfig>({
  model: {
    name: 'default',
    temperature: 0,
    maxTokens: 32,
  },
  workflowIntentPrompt: '',
  branchPrompt: '',
})

async function load() {
  loading.value = true
  try {
    form.value = await getPlatformRouterConfig()
  } finally {
    loading.value = false
  }
}

async function save() {
  saving.value = true
  try {
    form.value = await editPlatformRouterConfig(form.value)
    message.success(t('claw.setting.routerSaved'))
  } catch (err: unknown) {
    message.error(err instanceof Error ? err.message : t('common.saveFailed'))
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  load()
})
</script>

<template>
  <a-spin :spinning="loading">
    <a-form layout="vertical" class="max-w-3xl">
      <a-form-item :label="t('claw.setting.routerModel')">
        <ConfigModelSelector v-model:value="modelName" />
      </a-form-item>
      <div class="grid grid-cols-2 gap-x-3">
        <a-form-item :label="t('claw.setting.routerTemperature')">
          <a-input-number
            v-model:value="form.model.temperature"
            :min="0"
            :max="2"
            :step="0.1"
            :precision="1"
            class="w-full"
          />
        </a-form-item>
        <a-form-item :label="t('claw.setting.routerMaxTokens')">
          <a-input-number
            v-model:value="form.model.maxTokens"
            :min="1"
            :max="4096"
            :step="16"
            class="w-full"
          />
        </a-form-item>
      </div>
      <a-form-item :label="t('claw.setting.workflowIntentPrompt')">
        <a-textarea
          v-model:value="form.workflowIntentPrompt"
          :auto-size="{ minRows: 3, maxRows: 8 }"
        />
      </a-form-item>
      <a-form-item :label="t('claw.setting.branchPrompt')">
        <a-textarea
          v-model:value="form.branchPrompt"
          :auto-size="{ minRows: 3, maxRows: 8 }"
        />
      </a-form-item>
      <div class="flex justify-end">
        <a-button type="primary" :loading="saving" @click="save">
          <div class="inline-flex items-center gap-1">
            <Save class="w-4 h-4" aria-hidden="true" />
            {{ t('common.save') }}
          </div>
        </a-button>
      </div>
    </a-form>
  </a-spin>
</template>
