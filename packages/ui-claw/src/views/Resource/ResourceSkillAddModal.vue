<template>
  <a-modal
    width="var(--modal-width-default)"
    :keyboard="false"
    :mask-closable="false"
    :open="open"
    :title="$t('claw.resource.addSkillTitle')"
    :ok-text="$t('claw.resource.addBtn')"
    :cancel-text="$t('claw.resource.cancelBtn')"
    :confirm-loading="saving"
    @ok="handleOk"
    @cancel="emit('update:open', false)"
  >
    <a-form layout="vertical" class="mt-4">
      <a-form-item :label="$t('claw.resource.skillAddTypeLabel')" required>
        <a-radio-group v-model:value="form.type" button-style="solid">
          <a-radio-button value="git">
            <span class="inline-flex items-center gap-1">
              <GitBranch class="w-4 h-4" aria-hidden="true" />
              {{ $t('claw.resource.skillAddTypeGit') }}
            </span>
          </a-radio-button>
          <a-radio-button value="remote">
            <span class="inline-flex items-center gap-1">
              <Link class="w-4 h-4" aria-hidden="true" />
              {{ $t('claw.resource.skillAddTypeRemote') }}
            </span>
          </a-radio-button>
          <a-radio-button value="text">
            <span class="inline-flex items-center gap-1">
              <FileText class="w-4 h-4" aria-hidden="true" />
              {{ $t('claw.resource.skillAddTypeText') }}
            </span>
          </a-radio-button>
        </a-radio-group>
      </a-form-item>

      <a-form-item
        v-if="form.type === 'git'"
        :label="$t('claw.resource.skillRepoUrlLabel')"
        required
      >
        <a-textarea
          v-model:value="form.repoUrlsText"
          :rows="4"
          :placeholder="$t('claw.resource.skillRepoUrlPlaceholder')"
        />
      </a-form-item>

      <a-form-item
        v-if="form.type === 'remote'"
        :label="$t('claw.resource.skillRemoteUrlLabel')"
        required
      >
        <a-textarea
          v-model:value="form.urlsText"
          :rows="4"
          :placeholder="$t('claw.resource.skillRemoteUrlPlaceholder')"
        />
      </a-form-item>

      <a-form-item
        v-if="form.type === 'text'"
        :label="$t('claw.resource.skillTextLabel')"
        required
      >
        <a-textarea
          v-model:value="form.content"
          :rows="10"
          :placeholder="$t('claw.resource.skillTextPlaceholder')"
        />
      </a-form-item>

      <a-form-item :label="$t('claw.resource.skillOverwriteLabel')">
        <a-switch v-model:checked="form.overwrite" />
      </a-form-item>
    </a-form>
  </a-modal>
</template>

<script setup lang="ts">
import { addSkill, type SkillAddType } from '@/claw/api/skill'
import { testActionSet, testActionUnset } from '@/utils/test'
import { message } from 'ant-design-vue'
import { onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import FileText from '~icons/lucide/file-text'
import GitBranch from '~icons/lucide/git-branch'
import Link from '~icons/lucide/link'

const { t } = useI18n()

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{
  (e: 'update:open', val: boolean): void
  (e: 'created'): void
}>()

const saving = ref(false)
const form = reactive({
  type: 'text' as SkillAddType,
  repoUrlsText: '',
  urlsText: '',
  content: '',
  overwrite: false,
})

/** Split text into separate SKILL.md documents by detecting document boundaries */
function splitMultipleSkills(text: string): string[] {
  const trimmed = text.trim()
  if (!trimmed) return []
  const docs: string[] = []
  const lines = trimmed.split('\n')
  const current: string[] = []
  let state: 'outside' | 'frontmatter' | 'body' = 'outside'
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line === '---') {
      if (state === 'outside') {
        state = 'frontmatter'
        current.push(line)
      } else if (state === 'frontmatter') {
        state = 'body'
        current.push(line)
      } else if (state === 'body') {
        // --- in body context: check for blank line before to detect doc boundary
        if (i > 0 && lines[i - 1].trim() === '') {
          if (current.length > 0) {
            docs.push(current.join('\n').trim())
            current.length = 0
          }
          state = 'frontmatter'
          current.push(line)
        } else {
          current.push(line)
        }
      }
    } else {
      current.push(line)
    }
  }
  if (current.length > 0) {
    docs.push(current.join('\n').trim())
  }
  return docs.filter((d) => d.length > 0)
}

function resetForm() {
  form.type = 'text'
  form.repoUrlsText = ''
  form.urlsText = ''
  form.content = ''
  form.overwrite = false
}

watch(
  () => props.open,
  (val) => {
    if (val) resetForm()
  }
)

function buildPayload() {
  if (form.type === 'git') {
    const urls = form.repoUrlsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    return { type: form.type, repoUrls: urls, overwrite: form.overwrite }
  }
  if (form.type === 'remote') {
    const urls = form.urlsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    return { type: form.type, urls, overwrite: form.overwrite }
  }
  return {
    type: form.type,
    contents: splitMultipleSkills(form.content),
    overwrite: form.overwrite,
  }
}

function validateForm(): boolean {
  if (form.type === 'git') {
    const urls = form.repoUrlsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    if (urls.length === 0) {
      message.warning(t('claw.resource.skillRepoUrlRequired'))
      return false
    }
  } else if (form.type === 'remote') {
    const urls = form.urlsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    if (urls.length === 0) {
      message.warning(t('claw.resource.skillRemoteUrlRequired'))
      return false
    }
  } else if (form.type === 'text') {
    const docs = splitMultipleSkills(form.content)
    if (docs.length === 0) {
      message.warning(t('claw.resource.skillTextRequired'))
      return false
    }
  }
  return true
}

const handleOk = async () => {
  if (!validateForm()) return undefined
  saving.value = true
  try {
    const result = await addSkill(buildPayload())
    ;(window as any).__skillLastCreated = result.records
    emit('created')
    emit('update:open', false)
    message.success(t('claw.resource.skillAdded'))
    return result
  } catch (err: any) {
    message.error(
      err?.response?.data?.msg ??
        err?.response?.data?.message ??
        t('claw.resource.skillAddFailed')
    )
    return undefined
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  testActionSet('skill.add.setType', (type: SkillAddType) => {
    form.type = type
  })
  testActionSet('skill.add.fill', (data: Record<string, string>) => {
    if (data.type) form.type = data.type as SkillAddType
    if (data.repoUrlsText) form.repoUrlsText = data.repoUrlsText
    if (data.urlsText) form.urlsText = data.urlsText
    if (data.content) form.content = data.content
  })
  testActionSet('skill.add.submit', () => handleOk())
  testActionSet('modal.submit', () => handleOk())
  testActionSet('modal.close', () => emit('update:open', false))
})

onUnmounted(() => {
  testActionUnset('skill.add.setType')
  testActionUnset('skill.add.fill')
  testActionUnset('skill.add.submit')
  testActionUnset('modal.submit')
  testActionUnset('modal.close')
})
</script>
