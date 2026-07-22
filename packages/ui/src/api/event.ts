import apiClient from './client'

export interface WorkflowEventDef {
  name: string
  title: string
  description: string
  params: string[]
}

export interface WorkflowEventGroup {
  name: string
  title: string
  events: WorkflowEventDef[]
}

let cachedGroups: WorkflowEventGroup[] | null = null

/**
 * 获取工作流支持的事件分组列表
 * 数据来自后端统一入口，各模块事件通过条件编译注册
 */
export async function getWorkflowEventGroups(): Promise<WorkflowEventGroup[]> {
  if (cachedGroups) return cachedGroups
  const response = await apiClient.post('/event/groups')
  cachedGroups = response.data.data.groups ?? []
  return cachedGroups!
}

/** 重置缓存（测试用） */
export function resetWorkflowEventGroupCache(): void {
  cachedGroups = null
}
