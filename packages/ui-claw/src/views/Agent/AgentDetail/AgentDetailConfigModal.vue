<script setup lang="ts">
import PageMenu from '@/components/PageMenu.vue'
import type { Agent } from '@/types'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  BrainCircuit,
  ClipboardList,
  Clock,
  FileText,
  Layers,
  Settings,
  Sparkles,
} from 'lucide-vue-next'
import AgentDetailConfig from './AgentDetailConfig.vue'
import AgentDetailCron from './AgentDetailCron.vue'
import AgentDetailMemory from './AgentDetailMemory.vue'
import AgentDetailSetting from './AgentDetailSetting.vue'
import AgentDetailSoul from './AgentDetailSoul.vue'
import AgentDetailTask from './AgentDetailTask.vue'
import AgentDetailWorkflow from './AgentDetailWorkflow.vue'
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { testActionSet, testActionUnset } from '@/utils/test'

const props = defineProps<{
  open: boolean
  agentId: number
  agent: Agent | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  updated: [patch: Partial<Agent>]
}>()

const { t } = useI18n()

const activeMenu = ref('tasks')
// 外部 agent 仅保留「设置」菜单，其余（任务/定时/记忆/灵魂/工作流/资料）均为内置智能体专属
const builtinOnlyMenus = new Set([
  'tasks',
  'cron',
  'memory',
  'soul',
  'workflow',
  'config',
])
const isExternalToolAgent = computed(
  () => props.agent?.agentType === 'externalTool'
)
const canUseMenu = (menu: string) =>
  !isExternalToolAgent.value || !builtinOnlyMenus.has(menu)
const ensureActiveMenu = () => {
  if (!canUseMenu(activeMenu.value)) activeMenu.value = 'settings'
}

onMounted(() => {
  testActionSet('config.switchMenu', (menu: string) => {
    activeMenu.value = canUseMenu(menu) ? menu : 'settings'
  })
  testActionSet('config.close', () => {
    emit('update:open', false)
  })
})
onUnmounted(() => {
  testActionUnset('config.switchMenu')
  testActionUnset('config.close')
})

watch(isExternalToolAgent, ensureActiveMenu, { immediate: true })

const menuItems = computed(() =>
  [
    {
      key: 'tasks',
      label: t('claw.agent.menuTasks'),
      icon: ClipboardList,
    },
    { key: 'cron', label: t('claw.agent.menuCron'), icon: Clock },
    { key: 'memory', label: t('claw.agent.tabMemory'), icon: BrainCircuit },
    { key: 'soul', label: t('claw.agent.menuSoul'), icon: Sparkles },
    { key: 'workflow', label: t('claw.agent.menuWorkflow'), icon: Layers },
    { key: 'config', label: t('claw.agent.tabConfig'), icon: FileText },
    { key: 'settings', label: t('claw.agent.settingsTitle'), icon: Settings },
  ].filter((item) => canUseMenu(item.key))
)
</script>

<template>
  <a-modal
    :open="open"
    :title="t('claw.agent.settingsTitle')"
    width="var(--modal-width-large)"
    :footer="null"
    destroy-on-close
    @update:open="emit('update:open', $event)"
  >
    <div class="flex gap-4">
      <PageMenu v-model="activeMenu" :items="menuItems" />
      <div class="flex-1 min-w-0 overflow-auto">
        <AgentDetailTask v-if="activeMenu === 'tasks'" :agent-id="agentId" />
        <AgentDetailCron
          v-else-if="activeMenu === 'cron'"
          :agent-id="agentId"
        />
        <AgentDetailMemory
          v-else-if="activeMenu === 'memory'"
          :agent-id="agentId"
        />
        <AgentDetailSoul
          v-else-if="activeMenu === 'soul'"
          :agent-id="agentId"
        />
        <AgentDetailWorkflow
          v-else-if="activeMenu === 'workflow' && agent"
          :agent="agent"
        />
        <AgentDetailConfig v-else-if="activeMenu === 'config'" />
        <AgentDetailSetting
          v-else-if="activeMenu === 'settings' && agent"
          :agent="agent"
          @updated="emit('updated', $event)"
        />
      </div>
    </div>
  </a-modal>
</template>
