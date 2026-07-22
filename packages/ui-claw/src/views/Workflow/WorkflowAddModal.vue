<script setup lang="ts">
import { ref } from 'vue'
import { addWorkflow } from './api/workflow'
import { message } from 'ant-design-vue'
import { onMounted, onUnmounted } from 'vue'
import { testActionSet, testActionUnset } from '@/utils/test'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const emit = defineEmits<{ added: []; cancel: [] }>()
const visible = ref(false)
const form = ref({ name: '' })
const loading = ref(false)

function show() {
  visible.value = true
  form.value = { name: '' }
}

async function onOk() {
  if (!form.value.name.trim()) {
    message.warning(t('flow.addModal.nameRequired'))
    return
  }
  loading.value = true
  try {
    await addWorkflow({
      title: form.value.name.trim(),
      data: { nodes: [], edges: [] },
    })
    message.success(t('flow.addModal.created'))
    visible.value = false
    emit('added')
  } finally {
    loading.value = false
  }
}

defineExpose({ show })

onMounted(() => {
  testActionSet('workflow.add.fill', (name?: string) => {
    form.value.name = name || `测试工作流_${Date.now()}`
  })
  testActionSet('workflow.add.submit', () => {
    if (!form.value.name.trim()) form.value.name = `测试工作流_${Date.now()}`
    return onOk()
  })
})
onUnmounted(() => {
  testActionUnset('workflow.add.fill')
  testActionUnset('workflow.add.submit')
})
</script>

<template>
  <a-modal
    v-model:open="visible"
    :title="$t('flow.addModal.title')"
    :confirm-loading="loading"
    width="var(--modal-width-default)"
    @ok="onOk"
    @cancel="emit('cancel')"
  >
    <div class="py-2">
      <div class="text-sm text-gray-500 mb-1">
        {{ $t('flow.addModal.nameLabel') }}
      </div>
      <a-input
        v-model:value="form.name"
        :placeholder="$t('flow.addModal.namePlaceholder')"
        @press-enter="onOk"
      />
    </div>
  </a-modal>
</template>
