<script setup lang="ts">
import { userParamGet, userParamSet } from '@/api/userParam'
import ConfigModelSelector from '@/views/Config/ConfigModelSelector.vue'
import { message } from 'ant-design-vue'
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import BrainCircuit from '~icons/lucide/brain-circuit'
import ListChecks from '~icons/lucide/list-checks'
import ClipboardList from '~icons/lucide/clipboard-list'

const { t } = useI18n()
const loading = ref(false)

const memoryModel = ref('')
const taskTitleModel = ref('')
const backlogTitleModel = ref('')

onMounted(async () => {
  loading.value = true
  try {
    ;[memoryModel.value, taskTitleModel.value, backlogTitleModel.value] =
      await Promise.all([
        userParamGet('MemoryUpdateModel', ''),
        userParamGet('TaskTitleModel', ''),
        userParamGet('BacklogTitleModel', ''),
      ])
  } finally {
    loading.value = false
  }
})

async function save(key: string, val: string) {
  await userParamSet(key, val ?? '')
  message.success(t('config.promptModelSaved'))
}
</script>

<template>
  <div class="space-y-4">
    <div
      class="grid gap-4"
      style="grid-template-columns: repeat(auto-fill, minmax(320px, 1fr))"
    >
      <!-- 记忆更新模型 -->
      <div
        class="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 space-y-3"
      >
        <div class="flex items-center gap-2">
          <div
            class="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-900/30 flex items-center justify-center shrink-0"
          >
            <BrainCircuit class="w-4 h-4 text-violet-500" aria-hidden="true" />
          </div>
          <div>
            <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
              {{ t('config.memoryModelTitle') }}
            </div>
            <div class="text-xs text-gray-400 dark:text-gray-500">
              {{ t('config.memoryModelDesc') }}
            </div>
          </div>
        </div>
        <ConfigModelSelector
          :value="memoryModel"
          @update:value="
            (v) => {
              memoryModel = v
              save('MemoryUpdateModel', v)
            }
          "
        />
      </div>

      <!-- 任务标题生成模型 -->
      <div
        class="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 space-y-3"
      >
        <div class="flex items-center gap-2">
          <div
            class="w-8 h-8 rounded-lg bg-green-50 dark:bg-green-900/30 flex items-center justify-center shrink-0"
          >
            <ListChecks class="w-4 h-4 text-green-500" aria-hidden="true" />
          </div>
          <div>
            <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
              {{ t('config.taskTitleModelTitle') }}
            </div>
            <div class="text-xs text-gray-400 dark:text-gray-500">
              {{ t('config.taskTitleModelDesc') }}
            </div>
          </div>
        </div>
        <ConfigModelSelector
          :value="taskTitleModel"
          @update:value="
            (v) => {
              taskTitleModel = v
              save('TaskTitleModel', v)
            }
          "
        />
      </div>

      <!-- 需求标题生成模型 -->
      <div
        class="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 space-y-3"
      >
        <div class="flex items-center gap-2">
          <div
            class="w-8 h-8 rounded-lg bg-orange-50 dark:bg-orange-900/30 flex items-center justify-center shrink-0"
          >
            <ClipboardList class="w-4 h-4 text-orange-500" aria-hidden="true" />
          </div>
          <div>
            <div class="text-sm font-medium text-gray-800 dark:text-gray-200">
              {{ t('config.backlogTitleModelTitle') }}
            </div>
            <div class="text-xs text-gray-400 dark:text-gray-500">
              {{ t('config.backlogTitleModelDesc') }}
            </div>
          </div>
        </div>
        <ConfigModelSelector
          :value="backlogTitleModel"
          @update:value="
            (v) => {
              backlogTitleModel = v
              save('BacklogTitleModel', v)
            }
          "
        />
      </div>
    </div>
  </div>
</template>
