<template>
  <div class="h-full flex flex-col">
    <PageHeader back="/claw/project">
      <template #title>
        <ProjectDropdown
          :project-id="projectId"
          @select="handleProjectSwitch"
        />
      </template>
    </PageHeader>

    <!-- 主内容 -->
    <div class="flex-1 min-h-0 flex flex-col">
      <LoadingState :loading="loading">
        <div class="flex-1 min-h-0 overflow-hidden h-full">
          <a-tabs
            v-model:active-key="activeTab"
            class="h-full flex flex-col"
            :tab-bar-style="{ marginBottom: 0, overflowX: 'auto' }"
            :tab-bar-gutter="8"
          >
            <!-- 需求 Tab -->
            <a-tab-pane key="backlog">
              <template #tab>
                <span class="flex items-center">
                  <Layers class="w-4 h-4 mr-1.5" />{{
                    t('claw.project.tabBacklog')
                  }}
                </span>
              </template>
              <BacklogPanel v-if="project" :project="project" />
            </a-tab-pane>

            <!-- 目标 Tab -->
            <a-tab-pane key="objective">
              <template #tab>
                <span class="flex items-center">
                  <Target class="w-4 h-4 mr-1.5" />{{
                    t('claw.project.tabObjective')
                  }}
                </span>
              </template>
              <ObjectivePanel v-if="project" :project-id="project.id" />
            </a-tab-pane>

            <!-- 任务 Tab -->
            <a-tab-pane key="task">
              <template #tab>
                <span class="flex items-center">
                  <ListTodo class="w-4 h-4 mr-1.5" />{{
                    t('claw.project.tabTask')
                  }}
                </span>
              </template>
              <TaskPanel v-if="project" :project-id="project.id" />
            </a-tab-pane>

            <!-- 笔记 Tab -->
            <a-tab-pane key="note">
              <template #tab>
                <span class="flex items-center">
                  <FileText class="w-4 h-4 mr-1.5" />{{
                    t('claw.project.tabNotes')
                  }}
                </span>
              </template>
              <NotePanel
                v-if="project"
                :project="project"
                @refresh="loadProject"
              />
            </a-tab-pane>

            <!-- 事件 Tab -->
            <a-tab-pane key="event">
              <template #tab>
                <span class="flex items-center">
                  <Flag class="w-4 h-4 mr-1.5" />{{
                    t('claw.project.tabEvents')
                  }}
                </span>
              </template>
              <EventPanel :project="project" @refresh="loadProject" />
            </a-tab-pane>

            <!-- 指标 Tab -->
            <a-tab-pane key="metric">
              <template #tab>
                <span class="flex items-center">
                  <BarChart2 class="w-4 h-4 mr-1.5" />{{
                    t('claw.project.tabMetric')
                  }}
                </span>
              </template>
              <MetricPanel v-if="project" :project-id="project.id" />
            </a-tab-pane>

            <!-- 管理 Tab -->
            <a-tab-pane key="wiki">
              <template #tab>
                <span class="flex items-center">
                  <BookOpen class="w-4 h-4 mr-1.5" />{{
                    t('claw.project.tabWiki')
                  }}
                </span>
              </template>
              <WikiPanel v-if="project" :project-id="project.id" />
            </a-tab-pane>

            <!-- 智能体 Tab -->
            <a-tab-pane key="agent">
              <template #tab>
                <span class="flex items-center">
                  <Users class="w-4 h-4 mr-1.5" />{{
                    t('claw.project.tabAgent')
                  }}
                </span>
              </template>
              <ProjectDetailAgent v-if="project" :project-id="project.id" />
            </a-tab-pane>

            <!-- 管理 Tab -->
            <a-tab-pane key="manage">
              <template #tab>
                <span class="flex items-center">
                  <Settings class="w-4 h-4 mr-1.5" />{{
                    t('claw.project.tabManage')
                  }}
                </span>
              </template>
              <ProjectDetailManage
                :project="project"
                :summary-key="summaryKey"
                @delete="handleDelete"
                @refresh="loadProject"
              />
            </a-tab-pane>
          </a-tabs>
        </div>
      </LoadingState>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ProjectItem } from '@/claw/api/project'
import { getProject } from '@/claw/api/project'
import LoadingState from '@/components/LoadingState.vue'
import PageHeader from '@/components/PageHeader.vue'
import ProjectDropdown from '@/claw/components/ProjectDropdown.vue'
import { message } from 'ant-design-vue'
import { systemWs } from '@/utils/system'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import BarChart2 from '~icons/lucide/bar-chart-2'
import BookOpen from '~icons/lucide/book-open'

import FileText from '~icons/lucide/file-text'
import Flag from '~icons/lucide/flag'
import Layers from '~icons/lucide/layers'
import ListTodo from '~icons/lucide/list-todo'
import Settings from '~icons/lucide/settings'
import Target from '~icons/lucide/target'
import Users from '~icons/lucide/users'
import { testActionSet, testActionUnset } from '@/utils/test'
import BacklogPanel from '../Backlog/BacklogPanel.vue'
import EventPanel from '../Event/EventPanel.vue'
import ProjectDetailManage from './ProjectDetail/ProjectDetailManage.vue'
import MetricPanel from '../Metric/MetricPanel.vue'
import NotePanel from '../Note/NotePanel.vue'
import ObjectivePanel from '../Objective/ObjectivePanel.vue'
import ProjectDetailAgent from './ProjectDetail/ProjectDetailAgent.vue'
import TaskPanel from '../Task/TaskPanel.vue'
import WikiPanel from '../Wiki/WikiPanel.vue'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const projectId = ref(parseInt(route.params.id as string))
const project = ref<ProjectItem | null>(null)
const loading = ref(false)
const activeTab = ref((route.query.tab as string) || 'backlog')
const summaryKey = ref(0)

watch(activeTab, (tab) => {
  router.replace({ query: { ...route.query, tab } })
})

const handleProjectSwitch = (id: number) => {
  router.push({
    path: `/claw/project/${id}`,
    query: { tab: activeTab.value },
  })
}

const loadProject = async () => {
  loading.value = true
  project.value = null
  try {
    projectId.value = parseInt(route.params.id as string)
    project.value = await getProject(projectId.value)
    summaryKey.value += 1
  } catch (err) {
    console.error(err)
    message.error(t('claw.project.loadFailed'))
  } finally {
    loading.value = false
  }
}

const handleProjectUpdated = (data: Record<string, unknown>) => {
  if (data.projectId === projectId.value) {
    loadProject()
  }
}

onMounted(() => {
  loadProject()
  systemWs.on('claw:project:updated', handleProjectUpdated)
  testActionSet('page.ready', () => {})
  testActionSet('tab.switch', (tab: string) => {
    activeTab.value = tab
  })
})

onUnmounted(() => {
  systemWs.off('claw:project:updated', handleProjectUpdated)
  testActionUnset('page.ready')
  testActionUnset('tab.switch')
})

watch(
  () => route.params.id,
  (newId) => {
    if (newId) {
      loadProject()
      activeTab.value = (route.query.tab as string) || 'backlog'
    }
  }
)

const handleDelete = () => {
  message.success(t('claw.project.deleteSuccess'))
  router.push('/claw/project')
}
</script>

<style scoped>
:deep(.ant-tabs) {
  overflow: hidden;
}
:deep(.ant-tabs-nav) {
  margin-bottom: 0;
}
:deep(.ant-tabs-content-holder) {
  flex: 1;
  min-height: 0;
}
:deep(.ant-tabs-content) {
  height: 100%;
}
:deep(.ant-tabs-tabpane) {
  height: 100%;
  overflow-y: auto;
}
</style>
