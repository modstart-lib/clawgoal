import apiClient from './client'

export interface Skill {
  name: string
  version: string
  description: string
  tags: string[]
  requiredTools: string[]
  skillDir: string
  loadedAt: string
}

export interface SkillDetail extends Skill {
  promptContext: string
}

export type SkillAddType = 'git' | 'remote' | 'text'

export interface AddSkillPayload {
  type: SkillAddType
  /** Single git repo URL */
  repoUrl?: string
  /** Batch git repo URLs */
  repoUrls?: string[]
  /** Single remote URL */
  url?: string
  /** Batch remote URLs */
  urls?: string[]
  /** Single SKILL.md text content */
  content?: string
  /** Batch SKILL.md text contents */
  contents?: string[]
  overwrite?: boolean
}

export interface AddSkillResult {
  records: Array<{
    name: string
    version: string
    description: string
  }>
}

export const listSkills = async (): Promise<Skill[]> => {
  const res = await apiClient.post('/claw/skill/list')
  return res.data.data || []
}

export const getSkill = async (name: string): Promise<SkillDetail> => {
  const res = await apiClient.post('/claw/skill/detail', { name })
  return res.data.data
}

export const getSkillByDir = async (
  name: string,
  skillDir: string
): Promise<SkillDetail> => {
  const res = await apiClient.post('/claw/skill/detail', { name, skillDir })
  return res.data.data
}

export const deleteSkill = async (
  name: string,
  skillDir?: string
): Promise<void> => {
  await apiClient.post('/claw/skill/delete', { name, skillDir })
}

export const addSkill = async (
  payload: AddSkillPayload
): Promise<AddSkillResult> => {
  const res = await apiClient.post('/claw/skill/add', payload)
  return res.data.data
}
