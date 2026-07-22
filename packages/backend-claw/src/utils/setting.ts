import fs from 'fs'
import path from 'path'
import { getConfigFilePath } from '../../../backend/src/config/index.js'
import { expandTilde, resolvePath } from '../../../backend/src/config/env.js'
import { settingDb } from '../../../backend/src/storage/store/base.js'
import { jsonParse, jsonStringify } from '../../../backend/src/utils/json.js'

interface ClawSetting {
  skillDirs: string[]
}

const SETTING_CLAW = 'claw'

let clawSetting: ClawSetting = {
  skillDirs: [],
}

function parseEnvLine(line: string): [string, string] | null {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith('#')) return null
  const idx = trimmed.indexOf('=')
  if (idx <= 0) return null
  return [trimmed.slice(0, idx).trim(), trimmed.slice(idx + 1).trim()]
}

function resolveSkillDir(dir: string): string {
  const expanded = expandTilde(dir)
  const resolved = path.isAbsolute(expanded) ? expanded : resolvePath(expanded)
  try {
    return fs.realpathSync(resolved)
  } catch {
    return resolved
  }
}

export async function seedClawSettingFromEnvFile(): Promise<void> {
  if (process.env.SEED_DATA_INIT !== '1') return
  const envPath = getConfigFilePath().replace(/config\.ya?ml$/, '.env')
  if (!fs.existsSync(envPath)) return
  const env = Object.fromEntries(
    fs
      .readFileSync(envPath, 'utf-8')
      .split(/\r?\n/)
      .map(parseEnvLine)
      .filter((item): item is [string, string] => item !== null)
  )
  const row = await settingDb.getSetting(SETTING_CLAW)
  if (row) return
  const skillDirs = env.SETTING_CLAW_SKILL_DIRS
    ? env.SETTING_CLAW_SKILL_DIRS.split(',').map((item) => item.trim())
    : []
  await settingDb.upsertSetting(SETTING_CLAW, jsonStringify({ skillDirs }))
}

export async function refreshClawSettingCache(): Promise<void> {
  const row = await settingDb.getSetting(SETTING_CLAW)
  clawSetting = row
    ? (jsonParse(row.value, { skillDirs: [] }, SETTING_CLAW) as ClawSetting)
    : { skillDirs: [] }
}

export async function saveClawSetting(
  input: ClawSetting
): Promise<ClawSetting> {
  const skillDirs = Array.from(
    new Set(
      (input.skillDirs ?? [])
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    )
  )
  const next = { skillDirs }
  await settingDb.upsertSetting(SETTING_CLAW, jsonStringify(next))
  clawSetting = next
  return next
}

export function getStoredClawSetting(): ClawSetting {
  return {
    skillDirs: [...clawSetting.skillDirs],
  }
}

export function getCurrentClawSetting(): { skillDirs: string[] } {
  return {
    skillDirs: Array.from(
      new Set(
        [
          '~/.agents/skills',
          '~/.clawgoal/data/skills',
          ...clawSetting.skillDirs,
        ].map(resolveSkillDir)
      )
    ),
  }
}
