<template>
  <a-modal
    :keyboard="false"
    :mask-closable="false"
    :open="open"
    :title="
      $t('claw.resource.aiExecutorModalTitle', {
        title: connector?.title ?? '',
      })
    "
    :footer="null"
    width="var(--modal-width-large)"
    :body-style="{ minHeight: 'var(--modal-height-large)' }"
    @cancel="emit('update:open', false)"
  >
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="rounded-md border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
        >
          {{
            $t('claw.resource.aiExecutorCount', {
              count: localAiExecutors.length,
            })
          }}
        </span>
        <span
          class="rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400"
        >
          已启用 {{ enabledExecutorCount }}
        </span>
        <span
          class="rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400"
        >
          模型 {{ totalModelCount }}
        </span>
      </div>
      <a-button :loading="syncing" @click="handleRefresh">
        <div class="inline-flex items-center gap-1">
          <RefreshCw class="h-4 w-4" aria-hidden="true" />
          {{ $t('common.refresh') }}
        </div>
      </a-button>
    </div>

    <div
      v-if="localAiExecutors.length > 0"
      class="grid h-[min(68vh,720px)] min-h-0 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-[280px_minmax(0,1fr)]"
    >
      <div
        class="min-h-0 overflow-y-auto rounded-lg border border-gray-200 bg-gray-50/80 p-2 dark:border-gray-700 dark:bg-gray-900/50"
      >
        <div
          v-for="aiExecutor in localAiExecutors"
          :key="aiExecutor.name"
          role="button"
          tabindex="0"
          class="group mb-1.5 flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left transition last:mb-0"
          :class="
            selectedExecutorName === aiExecutor.name
              ? 'border-orange-200 bg-white dark:border-orange-900/70 dark:bg-gray-800'
              : 'border-transparent bg-transparent hover:bg-white dark:hover:bg-gray-800'
          "
          @click="selectedExecutorName = aiExecutor.name"
          @keydown.enter.prevent="selectedExecutorName = aiExecutor.name"
          @keydown.space.prevent="selectedExecutorName = aiExecutor.name"
        >
          <IDEIcon :name="aiExecutor.name" :size="18" class="shrink-0" />
          <span class="min-w-0 flex-1">
            <span
              class="block truncate text-sm font-semibold text-gray-800 dark:text-gray-100"
            >
              {{ aiExecutor.title }}
            </span>
            <span class="mt-0.5 flex items-center gap-2">
              <span class="truncate font-mono text-[11px] text-gray-400">
                {{ aiExecutor.name }}
              </span>
              <span
                class="shrink-0 rounded-full px-1.5 py-0.5 text-[10px]"
                :class="
                  aiExecutor.status === 'online'
                    ? 'bg-green-50 text-green-600 dark:bg-green-900/30 dark:text-green-300'
                    : 'bg-gray-100 text-gray-400 dark:bg-gray-700 dark:text-gray-500'
                "
              >
                {{ aiExecutor.status || 'unknown' }}
              </span>
            </span>
          </span>
          <span
            class="shrink-0 rounded-md bg-gray-100 px-1.5 py-1 font-mono text-[11px] text-gray-500 dark:bg-gray-700 dark:text-gray-300"
          >
            {{ (aiExecutor.models ?? []).length }}
          </span>
          <span
            class="flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 text-[11px]"
            :class="
              aiExecutor.enable !== false
                ? 'bg-orange-50 text-orange-600 dark:bg-orange-900/20 dark:text-orange-300'
                : 'bg-gray-100 text-gray-400 dark:bg-gray-700 dark:text-gray-500'
            "
          >
            <span
              class="h-1.5 w-1.5 rounded-full"
              :class="
                aiExecutor.enable !== false
                  ? 'bg-orange-500 dark:bg-orange-300'
                  : 'bg-gray-400 dark:bg-gray-500'
              "
            ></span>
            {{ aiExecutor.enable !== false ? '已启用' : '已禁用' }}
          </span>
        </div>
      </div>

      <div
        v-if="selectedAiExecutor"
        class="min-h-0 overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
      >
        <div class="grid h-full min-h-0 grid-rows-[auto_auto_minmax(0,1fr)]">
          <div
            class="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 px-4 py-3 dark:border-gray-700"
          >
            <div class="flex min-w-0 items-start gap-3">
              <div
                class="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-orange-50 dark:bg-orange-900/20"
              >
                <IDEIcon :name="selectedAiExecutor.name" :size="20" />
              </div>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <h3
                    class="m-0 truncate text-base font-semibold text-gray-900 dark:text-gray-100"
                  >
                    {{ selectedAiExecutor.title }}
                  </h3>
                  <span
                    v-if="selectedAiExecutor.status"
                    class="rounded-full border px-2 py-0.5 text-[11px]"
                    :class="
                      selectedAiExecutor.status === 'online'
                        ? 'border-green-200 bg-green-50 text-green-600 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300'
                        : 'border-gray-200 bg-gray-100 text-gray-400 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-500'
                    "
                  >
                    {{ selectedAiExecutor.status }}
                  </span>
                </div>
                <p class="mt-1 truncate font-mono text-xs text-gray-400">
                  {{ selectedAiExecutor.name }}
                </p>
              </div>
            </div>
            <a-switch
              :checked="selectedAiExecutor.enable !== false"
              :loading="togglingMap[selectedAiExecutor.name]"
              @change="handleSwitchChange(selectedAiExecutor.name, $event)"
            />
          </div>

          <div
            class="grid grid-cols-3 border-b border-gray-100 dark:border-gray-700"
          >
            <div class="px-4 py-3">
              <p class="mb-0.5 text-[11px] uppercase text-gray-400">模型</p>
              <p
                class="m-0 font-mono text-lg font-semibold text-gray-800 dark:text-gray-100"
              >
                {{ selectedModelStats.total }}
              </p>
            </div>
            <div
              class="border-l border-gray-100 px-4 py-3 dark:border-gray-700"
            >
              <p class="mb-0.5 text-[11px] uppercase text-gray-400">已启用</p>
              <p
                class="m-0 font-mono text-lg font-semibold text-green-600 dark:text-green-300"
              >
                {{ selectedModelStats.enabled }}
              </p>
            </div>
            <div
              class="border-l border-gray-100 px-4 py-3 dark:border-gray-700"
            >
              <p class="mb-0.5 text-[11px] uppercase text-gray-400">已禁用</p>
              <p
                class="m-0 font-mono text-lg font-semibold text-gray-500 dark:text-gray-300"
              >
                {{ selectedModelStats.disabled }}
              </p>
            </div>
          </div>

          <div class="min-h-0 overflow-y-auto p-3">
            <div
              v-if="(selectedAiExecutor.models ?? []).length > 0"
              class="grid grid-cols-1 gap-2 xl:grid-cols-2"
            >
              <div
                v-for="model in selectedAiExecutor.models"
                :key="`${selectedAiExecutor.name}:${model.name}`"
                class="flex min-w-0 items-center gap-3 rounded-md border border-gray-100 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-900/40"
              >
                <div class="min-w-0 flex-1">
                  <p
                    class="m-0 truncate text-sm font-medium text-gray-700 dark:text-gray-200"
                    :title="model.title || model.name"
                  >
                    {{ model.title || model.name }}
                  </p>
                  <p
                    v-if="model.title && model.title !== model.name"
                    class="m-0 mt-0.5 truncate font-mono text-[11px] text-gray-400"
                    :title="model.name"
                  >
                    {{ model.name }}
                  </p>
                </div>
                <a-switch
                  size="small"
                  :checked="model.enable !== false"
                  :loading="
                    togglingMap[
                      modelToggleKey(selectedAiExecutor.name, model.name)
                    ]
                  "
                  @change="
                    handleModelSwitchChange(
                      selectedAiExecutor.name,
                      model.name,
                      $event
                    )
                  "
                />
              </div>
            </div>
            <div
              v-else
              class="rounded-md border border-dashed border-gray-200 py-10 text-center text-sm text-gray-400 dark:border-gray-700"
            >
              暂无已同步模型
            </div>
          </div>
        </div>
      </div>

      <div
        v-else
        class="rounded-lg border border-dashed border-gray-200 py-10 text-center text-sm text-gray-400 dark:border-gray-700"
      >
        {{ $t('claw.resource.noSyncedAiExecutors') }}
      </div>
    </div>

    <div v-else class="py-10 text-center text-sm text-gray-400">
      {{ $t('claw.resource.noSyncedAiExecutors') }}
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import {
  type WorkspaceHostRow,
  type AiExecutorInfo,
  getWorkspaceHostList,
  requestWorkspaceHostSync,
  setAiExecutorEnable,
  setAiExecutorModelEnable,
} from '@/claw/api/workspaceHost'
import IDEIcon from '@/components/IDEIcon.vue'
import { systemWs } from '@/utils/system'
import { message } from 'ant-design-vue'
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import RefreshCw from '~icons/lucide/refresh-cw'
import { testActionSet, testActionUnset } from '@/utils/test'

const props = defineProps<{
  open: boolean
  connector: WorkspaceHostRow | null
}>()
const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
  (e: 'updated', row: WorkspaceHostRow): void
}>()

const { t } = useI18n()

const localAiExecutors = ref<AiExecutorInfo[]>([])
const selectedExecutorName = ref('')
const syncing = ref(false)
const togglingMap = reactive<Record<string, boolean>>({})

const enabledExecutorCount = computed(
  () => localAiExecutors.value.filter((item) => item.enable !== false).length
)
const totalModelCount = computed(() =>
  localAiExecutors.value.reduce(
    (total, item) => total + (item.models ?? []).length,
    0
  )
)
const selectedAiExecutor = computed(
  () =>
    localAiExecutors.value.find(
      (item) => item.name === selectedExecutorName.value
    ) ?? localAiExecutors.value[0]
)
const selectedModelStats = computed(() => {
  const models = selectedAiExecutor.value?.models ?? []
  const enabled = models.filter((item) => item.enable !== false).length
  return {
    total: models.length,
    enabled,
    disabled: models.length - enabled,
  }
})

const syncSelectedExecutor = () => {
  if (
    selectedExecutorName.value &&
    localAiExecutors.value.some(
      (item) => item.name === selectedExecutorName.value
    )
  ) {
    return
  }
  selectedExecutorName.value = localAiExecutors.value[0]?.name ?? ''
}

watch(
  () => localAiExecutors.value,
  () => syncSelectedExecutor()
)

watch(
  () => props.open,
  (val) => {
    if (val && props.connector) {
      localAiExecutors.value = [...(props.connector.aiExecutors ?? [])]
      syncSelectedExecutor()
      systemWs.onThrottle(
        'claw:workspaceHost:aiExecutorsUpdated',
        onAiExecutorsUpdated
      )
    } else {
      systemWs.offThrottle(
        'claw:workspaceHost:aiExecutorsUpdated',
        onAiExecutorsUpdated
      )
    }
  }
)

const onAiExecutorsUpdated = async (data: Record<string, unknown>) => {
  if (!props.connector || data.workspaceHostId !== props.connector.id) return
  await refreshFromDb()
}

const refreshFromDb = async () => {
  if (!props.connector) return
  const list = await getWorkspaceHostList()
  const updated = list.find((c) => c.id === props.connector!.id)
  if (updated) {
    localAiExecutors.value = [...(updated.aiExecutors ?? [])]
    emit('updated', updated)
  }
}

const handleRefresh = async () => {
  if (!props.connector) return
  syncing.value = true
  try {
    await requestWorkspaceHostSync(props.connector.id)
    await new Promise((res) => setTimeout(res, 500))
    await refreshFromDb()
    message.success(t('claw.resource.dataRefreshed'))
  } catch {
    message.error(t('claw.resource.refreshFailed'))
  } finally {
    syncing.value = false
  }
}

const handleSwitchChange = (name: string, val: unknown) => {
  handleToggleEnable(name, !!val)
}

const modelToggleKey = (name: string, model: string) => `${name}:${model}`

const handleModelSwitchChange = (name: string, model: string, val: unknown) => {
  handleToggleModelEnable(name, model, !!val)
}

const handleToggleEnable = async (name: string, enable: boolean) => {
  if (!props.connector) return
  togglingMap[name] = true
  try {
    const updated = await setAiExecutorEnable({
      id: props.connector.id,
      name,
      enable,
    })
    localAiExecutors.value = [...(updated.aiExecutors ?? [])]
    emit('updated', updated)
  } catch {
    message.error(t('claw.resource.operateFailed'))
  } finally {
    togglingMap[name] = false
  }
}

const handleToggleModelEnable = async (
  name: string,
  model: string,
  enable: boolean
) => {
  if (!props.connector) return
  const key = modelToggleKey(name, model)
  togglingMap[key] = true
  try {
    const updated = await setAiExecutorModelEnable({
      id: props.connector.id,
      name,
      model,
      enable,
    })
    localAiExecutors.value = [...(updated.aiExecutors ?? [])]
    emit('updated', updated)
  } catch {
    message.error(t('claw.resource.operateFailed'))
  } finally {
    togglingMap[key] = false
  }
}

onMounted(() => {
  testActionSet('list.refresh', () => handleRefresh())
})

onUnmounted(() => {
  testActionUnset('list.refresh')
})
</script>
