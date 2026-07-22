/**
 * Skills API routes
 *
 * POST /skills/list    — 列出所有已加载的技能
 * POST /skills/detail  — 获取单个技能详情 (body: { name, skillDir? })
 * POST /skills/add     — 添加技能 (body: { type, repoUrl(s)/url(s)/content(s), overwrite })
 *                        支持单/批量：repoUrl/url/content 为单值，repoUrls/urls/contents 为数组
 * POST /skills/delete  — 删除技能文件并卸载 (body: { name, skillDir? })
 */

import { Router } from 'express'
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { ResponseCodes } from '../../../../backend/src/api/types/constants'
import { apiHandler } from '../../../../backend/src/utils/api'
import { error, success } from '../../../../backend/src/utils/response'
import { getUserAgent } from '../../../../backend/src/utils/utils'
import { useI18n } from '../../locale/index.js'
import { parseSkillMd, skillRegistry } from '../../skills/index.js'

const router: Router = Router()
const execFileAsync = promisify(execFile)

interface PendingSkill {
  sourceDir: string
  name: string
  description: string
  version: string
}

function sanitizeSkillDirName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^-+|-+$/g, '')
}

async function pathExists(file: string): Promise<boolean> {
  try {
    await fs.access(file)
    return true
  } catch {
    return false
  }
}

async function collectSkillDirs(root: string): Promise<string[]> {
  if (await pathExists(path.join(root, 'SKILL.md'))) return [root]
  const entries = await fs.readdir(root, { withFileTypes: true })
  const dirs: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const dir = path.join(root, entry.name)
    if (await pathExists(path.join(dir, 'SKILL.md'))) dirs.push(dir)
  }
  return dirs
}

async function readPendingSkill(sourceDir: string): Promise<PendingSkill> {
  const content = await fs.readFile(path.join(sourceDir, 'SKILL.md'), 'utf8')
  const manifest = parseSkillMd(content, sourceDir)
  return {
    sourceDir,
    name: manifest.name,
    description: manifest.description,
    version: manifest.version,
  }
}

async function installSkillDirs(
  sourceDirs: string[],
  overwrite: boolean
): Promise<PendingSkill[]> {
  if (sourceDirs.length === 0) throw new Error('No SKILL.md found')

  const pending = await Promise.all(sourceDirs.map(readPendingSkill))
  const names = new Set<string>()
  for (const skill of pending) {
    if (!sanitizeSkillDirName(skill.name)) {
      throw new Error(`Invalid skill name: ${skill.name}`)
    }
    if (names.has(skill.name)) {
      throw new Error(`Duplicate skill name: ${skill.name}`)
    }
    names.add(skill.name)
  }

  const targetRoot = skillRegistry.getSkillsDir()
  await fs.mkdir(targetRoot, { recursive: true })
  for (const skill of pending) {
    const targetDir = path.join(targetRoot, sanitizeSkillDirName(skill.name))
    if (!overwrite && (await pathExists(targetDir))) {
      throw new Error(`Skill already exists: ${skill.name}`)
    }
  }

  for (const skill of pending) {
    const targetDir = path.join(targetRoot, sanitizeSkillDirName(skill.name))
    await fs.rm(targetDir, { recursive: true, force: true })
    await fs.cp(skill.sourceDir, targetDir, {
      recursive: true,
      filter: (src) => path.basename(src) !== '.git',
    })
  }
  await skillRegistry.loadAll()
  return pending
}

async function installSkillText(
  contents: string[],
  overwrite: boolean
): Promise<PendingSkill[]> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'claw-skill-text-'))
  try {
    const dirs: string[] = []
    for (let i = 0; i < contents.length; i++) {
      const skillDir = path.join(tmpDir, `skill-${i}`)
      await fs.mkdir(skillDir, { recursive: true })
      await fs.writeFile(path.join(skillDir, 'SKILL.md'), contents[i], 'utf8')
      dirs.push(skillDir)
    }
    return await installSkillDirs(dirs, overwrite)
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true })
  }
}

async function installSkillGit(
  repoUrls: string[],
  overwrite: boolean
): Promise<PendingSkill[]> {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'claw-skill-git-'))
  try {
    const allDirs: string[] = []
    for (let i = 0; i < repoUrls.length; i++) {
      const cloneDir = path.join(tmpRoot, `repo-${i}`)
      await execFileAsync(
        'git',
        ['clone', '--depth', '1', repoUrls[i], cloneDir],
        {
          timeout: 120_000,
        }
      )
      const dirs = await collectSkillDirs(cloneDir)
      allDirs.push(...dirs)
    }
    return await installSkillDirs(allDirs, overwrite)
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true })
  }
}

async function fetchRemoteSkills(urls: string[]): Promise<string[]> {
  const results = await Promise.all(
    urls.map(async (url) => {
      const res = await fetch(url, {
        headers: { 'User-Agent': getUserAgent() },
      })
      if (!res.ok)
        throw new Error(`Remote skill fetch failed (${url}): ${res.status}`)
      return await res.text()
    })
  )
  return results
}

/**
 * @Api /api/claw/skill/list
 * @Summary List skill
 * @ReturnDataExample [{"name":"skill-name","version":"1.0.0","description":"","tags":[],"skillDir":"/path/to/skill"}]
 */
router.post(
  '/claw/skill/list',
  apiHandler(async (_req, res) => {
    await skillRegistry.loadAll()
    const skills = skillRegistry.listAll().map((s) => {
      const { manifest, loadedAt, skillDir } = s
      return {
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        tags: manifest.tags ?? [],
        requiredTools: manifest.requiredTools ?? [],
        skillDir,
        loadedAt: loadedAt.toISOString(),
      }
    })
    return success(res, skills)
  })
)

/**
 * @Api /api/claw/skill/detail
 * @Summary Get detail skill
 * @BodyParam name string Skill name
 * @BodyParam skillDir? string Skill directory
 * @ReturnDataExample {"name":"skill-name","version":"1.0.0","description":"","promptContext":"","skillDir":"/path/to/skill"}
 */
router.post(
  '/claw/skill/detail',
  apiHandler(async (req, res) => {
    const { name, skillDir } = req.body
    const { t } = useI18n(req)
    if (!name) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.skillNameRequired')
      )
    }
    const matches = skillRegistry.findByName(String(name))
    if (!skillDir && matches.length > 1) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.skillDirRequired'))
    }
    const skill = skillRegistry.get(
      String(name),
      skillDir ? String(skillDir) : undefined
    )
    if (!skill) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.skillNotFound'))
    }
    const { manifest, skillDir: foundSkillDir, loadedAt } = skill
    return success(res, {
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      tags: manifest.tags ?? [],
      requiredTools: manifest.requiredTools ?? [],
      promptContext: manifest.promptContext ?? '',
      skillDir: foundSkillDir,
      loadedAt: loadedAt.toISOString(),
    })
  })
)

/**
 * @Api /api/claw/skill/add
 * @Summary Add skill (single or batch)
 * @BodyParam type string Add type: git | remote | text
 * @BodyParam repoUrl? string Git repository URL (single)
 * @BodyParam repoUrls? string[] Git repository URLs (batch)
 * @BodyParam url? string Remote SKILL.md URL (single)
 * @BodyParam urls? string[] Remote SKILL.md URLs (batch)
 * @BodyParam content? string SKILL.md text content (single)
 * @BodyParam contents? string[] SKILL.md text contents (batch)
 * @BodyParam overwrite? boolean Replace existing skill with the same name
 * @ReturnDataExample {"records":[{"name":"skill-name","version":"1.0.0","description":""}]}
 */
router.post(
  '/claw/skill/add',
  apiHandler(async (req, res) => {
    const { type, repoUrl, url, content, repoUrls, urls, contents, overwrite } =
      req.body
    const { t } = useI18n(req)
    try {
      let records: PendingSkill[] = []
      if (type === 'git') {
        const gitUrls: string[] = [
          ...(Array.isArray(repoUrls) ? repoUrls : []),
          ...(repoUrl ? [String(repoUrl)] : []),
        ]
        if (gitUrls.length === 0) {
          return error(
            res,
            ResponseCodes.DEFAULT_ERROR,
            t('claw.skillRepoUrlRequired')
          )
        }
        records = await installSkillGit(gitUrls, Boolean(overwrite))
      } else if (type === 'remote') {
        const remoteUrls: string[] = [
          ...(Array.isArray(urls) ? urls : []),
          ...(url ? [String(url)] : []),
        ]
        if (remoteUrls.length === 0) {
          return error(
            res,
            ResponseCodes.DEFAULT_ERROR,
            t('claw.skillUrlRequired')
          )
        }
        records = await installSkillText(
          await fetchRemoteSkills(remoteUrls),
          Boolean(overwrite)
        )
      } else if (type === 'text') {
        const textContents: string[] = [
          ...(Array.isArray(contents) ? contents : []),
          ...(content ? [String(content)] : []),
        ]
        if (textContents.length === 0) {
          return error(
            res,
            ResponseCodes.DEFAULT_ERROR,
            t('claw.skillContentRequired')
          )
        }
        records = await installSkillText(textContents, Boolean(overwrite))
      } else {
        return error(
          res,
          ResponseCodes.DEFAULT_ERROR,
          t('claw.skillAddTypeRequired')
        )
      }
      return success(
        res,
        {
          records: records.map(({ name, version, description }) => ({
            name,
            version,
            description,
          })),
        },
        t('claw.skillAdded')
      )
    } catch (err: any) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        err?.message || t('claw.skillAddFailed')
      )
    }
  })
)

/**
 * @Api /api/claw/skill/delete
 * @Summary Remove skill
 * @BodyParam name string Skill name
 * @BodyParam skillDir? string Skill directory
 * @ReturnDataExample {"success":true}
 */
router.post(
  '/claw/skill/delete',
  apiHandler(async (req, res) => {
    const { name, skillDir } = req.body
    const { t } = useI18n(req)
    if (!name) {
      return error(
        res,
        ResponseCodes.DEFAULT_ERROR,
        t('claw.skillNameRequired')
      )
    }
    const matches = skillRegistry.findByName(String(name))
    if (!skillDir && matches.length > 1) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.skillDirRequired'))
    }
    const skill = skillRegistry.get(
      String(name),
      skillDir ? String(skillDir) : undefined
    )
    if (!skill) {
      return error(res, ResponseCodes.DEFAULT_ERROR, t('claw.skillNotFound'))
    }
    await fs.rm(skill.skillDir, { recursive: true, force: true })
    skillRegistry.unload(String(name), skill.skillDir)
    return success(res, null, t('claw.skillDeleted'))
  })
)

export default router
