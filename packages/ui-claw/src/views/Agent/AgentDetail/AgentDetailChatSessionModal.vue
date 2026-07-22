<script setup lang="ts">
import AgentSessionList from '@/claw/components/AgentSessionList.vue'
import { onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { testActionSet, testActionUnset } from '@/utils/test'

const { t } = useI18n()

const props = defineProps<{
  open: boolean
  agentId: number
  currentSessionId: number
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  switch: [sessionId: number]
}>()

const sessionListRef = ref<InstanceType<typeof AgentSessionList>>()

const handleSwitch = (sessionId: number) => {
  if (sessionId === props.currentSessionId) return
  emit('switch', sessionId)
  emit('update:open', false)
}

onMounted(() => {
  testActionSet('list.refresh', () => {
    sessionListRef.value?.refresh()
  })
})
onUnmounted(() => {
  testActionUnset('list.refresh')
})
</script>

<template>
  <a-modal
    :open="open"
    :title="t('claw.agent.sessionHistoryTitle')"
    width="var(--modal-width-default)"
    :footer="null"
    destroy-on-close
    @update:open="emit('update:open', $event)"
  >
    <div style="min-height: 400px" class="flex flex-col">
      <AgentSessionList
        ref="sessionListRef"
        :agent-id="agentId"
        :current-session-id="currentSessionId"
        :active="open"
        hide-new-session
        @switch="handleSwitch"
      />
    </div>
  </a-modal>
</template>
