import apiClient from './client'

export interface PlatformRouterConfig {
  model: {
    name: string | string[]
    temperature?: number
    maxTokens?: number
  }
  workflowIntentPrompt: string
  branchPrompt: string
}

export interface ClawSetting {
  skillDirs: string[]
}

export async function getPlatformRouterConfig(): Promise<PlatformRouterConfig> {
  const res = await apiClient.post('/claw/config/router/get', {})
  return res.data.data?.record
}

export async function editPlatformRouterConfig(
  input: PlatformRouterConfig
): Promise<PlatformRouterConfig> {
  const res = await apiClient.post('/claw/config/router/edit', input)
  return res.data.data?.record
}

export async function getClawSetting(): Promise<ClawSetting> {
  const res = await apiClient.post('/claw/config/setting/get', {})
  return res.data.data?.record
}

export async function saveClawSetting(
  input: ClawSetting
): Promise<ClawSetting> {
  const res = await apiClient.post('/claw/config/setting/save', input)
  return res.data.data?.record
}
