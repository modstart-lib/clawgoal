<script setup lang="ts">
/**
 * ProjectViewer — 项目图标 + 标题只读展示
 *
 * Props:
 *   projectId  number   项目 ID（必填）
 *   projects   ProjectItem[]  全部项目列表（父组件注入，避免重复请求）
 *
 * 如未传 projects 则组件自行请求。
 */
import { listProjects, type ProjectItem } from '@/claw/api/project'
import { computed, onMounted, ref } from 'vue'
import IconViewer from '@/components/IconViewer.vue'

const props = defineProps<{
  projectId: number
  projects?: ProjectItem[]
}>()

const localProjects = ref<ProjectItem[]>([])

onMounted(async () => {
  if (!props.projects) {
    localProjects.value = await listProjects().catch(() => [])
  }
})

const allProjects = computed(() => props.projects ?? localProjects.value)

const project = computed(() =>
  allProjects.value.find((p) => p.id === props.projectId)
)
</script>

<template>
  <span
    v-if="project"
    class="inline-flex items-center gap-1 min-w-0"
    :style="{ color: project.color || '#6366f1' }"
  >
    <IconViewer
      v-if="project.logo"
      :name="project.logo"
      class="w-4 h-4 shrink-0"
    />
    <span class="truncate text-sm">{{ project.title }}</span>
  </span>
</template>
