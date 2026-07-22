<template>
  <a-modal
    :keyboard="false"
    :mask-closable="false"
    :open="open"
    :title="
      editingItem
        ? t('claw.project.wikiEditTitle')
        : t('claw.project.wikiAddTitle')
    "
    width="var(--modal-width-large)"
    :body-style="{ minHeight: 'var(--modal-height-large)' }"
    :footer="null"
    @cancel="handleCancel"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-4 py-2">
      <!-- 类型 -->
      <div>
        <div
          class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
        >
          {{ t('claw.project.wikiTypeLabel') }}
        </div>
        <a-radio-group v-model:value="form.type" button-style="solid">
          <a-radio-button value="manual">{{
            t('claw.project.wikiTypeManual')
          }}</a-radio-button>
          <a-radio-button value="syncUrl">{{
            t('claw.project.wikiTypeSyncUrl')
          }}</a-radio-button>
          <a-radio-button value="syncPath">{{
            t('claw.project.wikiTypeSyncPath')
          }}</a-radio-button>
        </a-radio-group>
      </div>

      <!-- syncUrl 类型字段 -->
      <template v-if="form.type === 'syncUrl'">
        <div>
          <div
            class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
          >
            {{ t('claw.project.wikiSyncUrlLabel') }}
            <span class="text-red-500">*</span>
          </div>
          <a-input
            v-model:value="form.syncUrl"
            :placeholder="t('claw.project.wikiSyncUrlPlaceholder')"
            allow-clear
            @change="onSyncUrlChange"
          />
        </div>
        <div>
          <div
            class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
          >
            {{ t('claw.project.wikiSyncIntervalLabel') }}
          </div>
          <a-input-number
            v-model:value="form.syncInterval"
            :min="1"
            :max="365"
            :addon-after="t('claw.project.wikiSyncIntervalUnit')"
            class="w-48"
          />
        </div>
      </template>

      <!-- syncPath 类型字段 -->
      <template v-if="form.type === 'syncPath'">
        <div>
          <div
            class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
          >
            {{ t('claw.project.wikiSyncPathLabel') }}
            <span class="text-red-500">*</span>
          </div>
          <div class="flex gap-2">
            <a-input
              v-model:value="form.syncPath"
              :placeholder="t('claw.project.wikiSyncPathPlaceholder')"
              allow-clear
              class="flex-1"
            />
            <SystemDirSelectorButton @select="(p) => (form.syncPath = p)" />
          </div>
        </div>
        <div>
          <div
            class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
          >
            {{ t('claw.project.wikiSyncIntervalLabel') }}
          </div>
          <a-input-number
            v-model:value="form.syncInterval"
            :min="1"
            :max="365"
            :addon-after="t('claw.project.wikiSyncIntervalUnit')"
            class="w-48"
          />
        </div>
      </template>

      <!-- 手动类型：内容在前，标题在后（标题可自动生成） -->
      <template v-if="form.type === 'manual'">
        <div>
          <div
            class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
          >
            {{ t('claw.project.wikiContentLabel') }}
            <span class="text-red-500">*</span>
          </div>
          <MarkdownEditor
            v-model="form.content"
            :placeholder="t('claw.project.wikiContentPlaceholder')"
          />
        </div>
        <div>
          <div
            class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
          >
            {{ t('claw.project.wikiTitleLabel') }}
          </div>
          <div class="flex items-center gap-2">
            <a-input
              v-model:value="form.title"
              :placeholder="
                autoGen.generatingTitle.value
                  ? t('claw.project.titlePlaceholderGenerating')
                  : t('claw.project.wikiTitlePlaceholder')
              "
              :maxlength="200"
              class="flex-1"
              @focus="autoGen.handleTitleFocus"
            />
            <AiRegenerateButton
              :loading="autoGen.generatingTitle.value"
              @click="autoGen.regenerateTitle()"
            />
          </div>
        </div>
      </template>

      <!-- 同步类型：标题在前，内容在后 -->
      <template v-else>
        <div>
          <div
            class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
          >
            {{ t('claw.project.wikiTitleLabel') }}
            <span class="text-red-500">*</span>
          </div>
          <a-input
            v-model:value="form.title"
            :placeholder="t('claw.project.wikiTitlePlaceholder')"
            :maxlength="200"
          />
        </div>
        <div>
          <div
            class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
          >
            {{ t('claw.project.wikiContentLabel') }}
          </div>
          <MarkdownEditor
            v-model="form.content"
            :placeholder="t('claw.project.wikiContentPlaceholder')"
          />
        </div>
      </template>

      <!-- 来源链接 -->
      <div>
        <div
          class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
        >
          {{ t('claw.project.wikiSourceUrlLabel') }}
        </div>
        <a-input
          v-model:value="form.sourceUrl"
          :placeholder="t('claw.project.wikiSourceUrlPlaceholder')"
          allow-clear
        />
      </div>
      <div>
        <div
          class="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
        >
          {{ t('claw.event.metaTitle') }}
        </div>
        <MetaEditor v-model="form.meta" />
      </div>
    </div>

    <!-- 自定义底部按钮 -->
    <div
      class="flex justify-end gap-2 pt-4 border-t border-gray-200 dark:border-gray-700"
    >
      <a-button @click="handleCancel">{{ t('claw.project.cancel') }}</a-button>
      <a-button
        type="primary"
        :loading="saving"
        :disabled="autoGen.generatingTitle.value"
        @click="handleSave"
      >
        <template v-if="autoGen.generatingTitle.value">
          {{ t('claw.project.generatingTitle') }}
        </template>
        <template v-else>
          {{ t('claw.project.save') }}
        </template>
      </a-button>
    </div>
  </a-modal>
</template>

<script setup lang="ts">
import {
  addWiki,
  editWiki,
  generateWikiTitle,
  type Wiki,
  type WikiType,
} from '@/claw/api/wiki'
import MarkdownEditor from '@/components/MarkdownEditor.vue'
import MetaEditor from '@/components/MetaEditor.vue'
import SystemDirSelectorButton from '@/components/SystemDirSelectorButton.vue'
import { useAutoGenerate } from '@/composables/useAutoGenerate'
import AiRegenerateButton from '@/components/AiRegenerateButton.vue'
import { message } from 'ant-design-vue'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { testActionSet, testActionUnset } from '@/utils/test'

const { t } = useI18n()

const props = defineProps<{
  open: boolean
  projectId: number
  editingItem: Wiki | null
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'refresh'): void
}>()

const saving = ref(false)
const form = ref({
  type: 'manual' as WikiType,
  title: '',
  content: '',
  sourceUrl: '',
  syncUrl: '',
  syncPath: '',
  syncInterval: 1,
  meta: null as Record<string, unknown> | null,
})

const autoGen = useAutoGenerate({
  sourceField: () => form.value.content,
  titleField: () => form.value.title,
  setTitle: (v: string) => {
    form.value.title = v
  },
  generateTitle: async (content: string) => {
    const title = await generateWikiTitle(content)
    return title || ''
  },
})

const resetForm = () => {
  form.value = {
    type: 'manual',
    title: '',
    content: '',
    sourceUrl: '',
    syncUrl: '',
    syncPath: '',
    syncInterval: 1,
    meta: null,
  }
}

watch(
  () => props.editingItem,
  (item) => {
    if (item) {
      form.value = {
        type: item.type || 'manual',
        title: item.title,
        content: item.content || '',
        sourceUrl: item.sourceUrl || '',
        syncUrl: item.syncUrl || '',
        syncPath: item.syncPath || '',
        syncInterval: item.syncInterval ?? 1,
        meta: item.meta ?? null,
      }
    } else {
      resetForm()
    }
  },
  { immediate: true }
)

watch(
  () => props.open,
  (val) => {
    if (!val) resetForm()
  }
)

const handleCancel = () => {
  emit('update:open', false)
}

function onSyncUrlChange() {
  form.value.sourceUrl = form.value.syncUrl
}

const handleSave = async () => {
  // 自动生成标题（手动类型时）
  await autoGen.generateBeforeSubmit()

  if (form.value.type === 'manual') {
    if (!form.value.content.trim()) {
      message.warning(t('claw.project.wikiContentRequired'))
      return
    }
  } else if (form.value.type === 'syncUrl') {
    if (!form.value.syncUrl.trim()) {
      message.warning(t('claw.project.wikiSyncUrlRequired'))
      return
    }
    if (!form.value.title.trim()) {
      message.warning(t('claw.project.wikiTitleRequired'))
      return
    }
  } else if (form.value.type === 'syncPath') {
    if (!form.value.syncPath.trim()) {
      message.warning(t('claw.project.wikiSyncPathRequired'))
      return
    }
    if (!form.value.title.trim()) {
      message.warning(t('claw.project.wikiTitleRequired'))
      return
    }
  }
  saving.value = true
  try {
    const payload = {
      title: form.value.title || form.value.syncUrl || form.value.syncPath,
      content: form.value.content || undefined,
      sourceUrl: form.value.sourceUrl || undefined,
      meta: form.value.meta ?? undefined,
      type: form.value.type,
      syncUrl:
        form.value.type === 'syncUrl'
          ? form.value.syncUrl || undefined
          : undefined,
      syncPath:
        form.value.type === 'syncPath'
          ? form.value.syncPath || undefined
          : undefined,
      syncInterval:
        form.value.type === 'syncUrl' || form.value.type === 'syncPath'
          ? form.value.syncInterval
          : undefined,
    }
    if (props.editingItem) {
      await editWiki(props.editingItem.id, payload)
      message.success(t('claw.project.wikiUpdated'))
    } else {
      await addWiki({ projectId: props.projectId, ...payload })
      message.success(t('claw.project.wikiAdded'))
    }
    emit('update:open', false)
    emit('refresh')
  } catch {
    message.error(t('claw.project.wikiSaveFailed'))
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  testActionSet('modal.fillTitle', (title: string) => {
    form.value.title = title
  })
  testActionSet('claw.wiki.modal.fillTitle', (title: string) => {
    form.value.title = title
  })
  testActionSet('modal.fillContent', (val: string) => {
    form.value.content = val
  })
  testActionSet('claw.wiki.modal.fillContent', (val: string) => {
    form.value.content = val
  })
  testActionSet('modal.submit', () => handleSave())
  testActionSet('claw.wiki.modal.submit', () => handleSave())
  testActionSet('modal.close', () => emit('update:open', false))
  testActionSet('claw.wiki.modal.close', () => emit('update:open', false))
})

onUnmounted(() => {
  testActionUnset('modal.fillTitle')
  testActionUnset('claw.wiki.modal.fillTitle')
  testActionUnset('modal.fillContent')
  testActionUnset('claw.wiki.modal.fillContent')
  testActionUnset('modal.submit')
  testActionUnset('claw.wiki.modal.submit')
  testActionUnset('modal.close')
  testActionUnset('claw.wiki.modal.close')
})
</script>
