<template>
  <a-modal
    width="var(--modal-width-default)"
    :keyboard="false"
    :mask-closable="false"
    :open="open"
    :title="$t('claw.resource.skillSettingTitle')"
    :ok-text="$t('claw.resource.saveBtn')"
    :cancel-text="$t('claw.resource.cancelBtn')"
    :confirm-loading="saving"
    @ok="handleSave"
    @cancel="emit('update:open', false)"
  >
    <a-form layout="vertical" class="mt-4">
      <a-form-item :label="$t('claw.resource.skillDirListLabel')">
        <div class="space-y-2">
          <div
            v-for="(dir, index) in skillDirs"
            :key="`${dir}-${index}`"
            class="flex items-center gap-2 group"
          >
            <div
              class="flex-1 text-sm text-gray-700 dark:text-gray-300 truncate py-1"
            >
              {{ dir }}
            </div>
            <a-button
              danger
              class="inline-flex items-center shrink-0"
              @click="removeDir(index)"
            >
              <Trash2 class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </div>

          <!-- Gray plus icon to add directory -->
          <div class="flex justify-center pt-1">
            <a-button
              type="text"
              class="inline-flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
              @click="openDirSelector = true"
            >
              <Plus class="w-5 h-5" aria-hidden="true" />
            </a-button>
          </div>

          <EmptyState
            v-if="skillDirs.length === 0"
            :description="$t('claw.resource.noSkillDir')"
          />
        </div>
      </a-form-item>
    </a-form>

    <SystemDirSelector
      v-model:open="openDirSelector"
      @select="addSelectedDir"
    />
  </a-modal>
</template>

<script setup lang="ts">
import { getClawSetting, saveClawSetting } from '@/claw/api/config'
import EmptyState from '@/components/EmptyState.vue'
import SystemDirSelector from '@/components/SystemDirSelector.vue'
import { testActionSet, testActionUnset } from '@/utils/test'
import { message } from 'ant-design-vue'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Plus from '~icons/lucide/plus'
import Trash2 from '~icons/lucide/trash-2'

const { t } = useI18n()

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
  (e: 'saved'): void
}>()

const saving = ref(false)
const openDirSelector = ref(false)
const skillDirs = ref<string[]>([])
const skipNextOpenLoad = ref(false)

function normalizeDirs(dirs: string[]) {
  return Array.from(
    new Set(dirs.map((item) => item.trim()).filter((item) => item.length > 0))
  )
}

async function loadSetting() {
  try {
    const record = await getClawSetting()
    skillDirs.value = normalizeDirs(record?.skillDirs ?? [])
  } catch {
    message.error(t('claw.resource.skillSettingLoadFailed'))
  }
}

function addSelectedDir(dir: string) {
  skillDirs.value = normalizeDirs([...skillDirs.value, dir])
}

function removeDir(index: number) {
  skillDirs.value.splice(index, 1)
}

async function handleSave() {
  saving.value = true
  try {
    skillDirs.value = normalizeDirs(skillDirs.value)
    const record = await saveClawSetting({ skillDirs: skillDirs.value })
    skillDirs.value = normalizeDirs(record.skillDirs)
    emit('saved')
    emit('update:open', false)
    message.success(t('claw.resource.skillSettingSaved'))
  } catch {
    message.error(t('claw.resource.skillSettingSaveFailed'))
  } finally {
    saving.value = false
  }
}

watch(
  () => props.open,
  (val) => {
    if (val) {
      if (skipNextOpenLoad.value) {
        skipNextOpenLoad.value = false
        return
      }
      loadSetting()
    }
  }
)

onMounted(() => {
  testActionSet('skill.setting.open', async () => {
    skipNextOpenLoad.value = true
    emit('update:open', true)
    await loadSetting()
  })
  testActionSet('skill.setting.fill', (dirs: string[] | string) => {
    skillDirs.value = normalizeDirs(Array.isArray(dirs) ? dirs : [dirs])
  })
  testActionSet('skill.setting.addDir', (dir: string) => addSelectedDir(dir))
  testActionSet('skill.setting.submit', () => handleSave())
})

onUnmounted(() => {
  testActionUnset('skill.setting.open')
  testActionUnset('skill.setting.fill')
  testActionUnset('skill.setting.addDir')
  testActionUnset('skill.setting.submit')
})
</script>
