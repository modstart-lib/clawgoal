/**
 * Skill registry for the bot system.
 * Skills are Markdown-based prompt context injectors loaded from a skills directory.
 * Each skill is a directory containing a single SKILL.md file with YAML frontmatter.
 *
 * SKILL.md format:
 *   ---
 *   name: my-skill
 *   version: 1.0.0
 *   description: What this skill does
 *   tags: [tag1, tag2]
 *   requiredTools: [web_batch_search]
 *   ---
 *   Markdown prompt context injected into the Model system prompt...
 */

import yaml from 'js-yaml'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createLogger } from '../kernel/logger.js'
import type { InstalledSkill, SkillManifest } from '../types/index.js'

const logger = createLogger('skills')

/**
 * Parse a SKILL.md file with YAML frontmatter.
 *
 * Frontmatter fields (all at top level):
 *   name        — required, unique skill identifier
 *   description — required, short human-readable description
 *   version     — optional, semver string (default: "1.0.0")
 *   tags        — optional, array of strings
 *   requiredTools — optional, array of built-in tool names this skill needs
 *
 * Everything after the closing `---` is the Markdown prompt context.
 */
export function parseSkillMd(content: string, skillDir: string): SkillManifest {
  if (!content.startsWith('---')) {
    throw new Error(`SKILL.md in ${skillDir} does not contain YAML frontmatter`)
  }
  const end = content.indexOf('\n---', 3)
  if (end === -1) {
    throw new Error(`SKILL.md in ${skillDir} has unclosed frontmatter`)
  }
  const frontmatter = content.slice(3, end).trim()
  const promptContext = content.slice(end + 4).trim()

  const obj = yaml.load(frontmatter) as Record<string, unknown>
  if (typeof obj['name'] !== 'string') {
    throw new Error(`SKILL.md in ${skillDir} missing required "name" field`)
  }
  if (typeof obj['description'] !== 'string') {
    throw new Error(
      `SKILL.md in ${skillDir} missing required "description" field`
    )
  }

  return {
    name: obj['name'],
    version: typeof obj['version'] === 'string' ? obj['version'] : '1.0.0',
    description: obj['description'].trim(),
    promptContext: promptContext || undefined,
    tags: Array.isArray(obj['tags']) ? (obj['tags'] as string[]) : undefined,
    requiredTools: Array.isArray(obj['requiredTools'])
      ? (obj['requiredTools'] as string[])
      : undefined,
  }
}

export class SkillRegistry {
  private skills: InstalledSkill[] = []
  /** Name → absolute skill directory path mapping, for Model tool lookup */
  private skillPathMap = new Map<string, string>()
  private skillsDirs: string[]

  constructor(skillsDir: string | string[]) {
    this.skillsDirs = Array.isArray(skillsDir) ? skillsDir : [skillsDir]
  }

  setSkillDirs(skillsDir: string | string[]): void {
    this.skillsDirs = Array.isArray(skillsDir) ? skillsDir : [skillsDir]
  }

  /** Load all skills from all configured skill directories */
  async loadAll(): Promise<void> {
    this.skills = []
    this.skillPathMap.clear()
    for (const dir of this.skillsDirs) {
      await this.loadDir(dir)
    }
    logger.info(
      `Loaded ${this.skills.length} skills total from ${this.skillsDirs.length} dir(s)`
    )
  }

  /** Load all skills from a single directory */
  private async loadDir(dir: string): Promise<void> {
    try {
      try {
        await fs.access(dir)
      } catch {
        return
      }
      const entries = await fs.readdir(dir, { withFileTypes: true })
      const loaded: string[] = []
      const failed: string[] = []

      for (const entry of entries) {
        const skillDir = path.join(dir, entry.name)
        if (!entry.isDirectory()) {
          if (!entry.isSymbolicLink()) continue
          try {
            const stat = await fs.stat(skillDir)
            if (!stat.isDirectory()) continue
          } catch {
            continue
          }
        }
        const ok = await this.loadSkill(skillDir)
        if (ok) loaded.push(entry.name)
        else failed.push(entry.name)
      }

      const failedNote = failed.length
        ? `, ${failed.length} failed: ${failed.join(', ')}`
        : ''
      logger.debug(
        `Scanned skill dir: ${dir} — ${loaded.length} loaded: [${loaded.join(', ')}]${failedNote}`
      )
    } catch (err) {
      logger.warn(`Could not load skills directory: ${dir}: ${String(err)}`)
    }
  }

  /**
   * Load a single skill from its directory.
   * The directory must contain a SKILL.md file with YAML frontmatter.
   */
  async loadSkill(skillDir: string): Promise<boolean> {
    const skillMdPath = path.join(skillDir, 'SKILL.md')
    try {
      const content = await fs.readFile(skillMdPath, 'utf8')
      const manifest = parseSkillMd(content, skillDir)
      this.skills.push({
        manifest,
        skillDir,
        loadedAt: new Date(),
      })
      if (!this.skillPathMap.has(manifest.name)) {
        this.skillPathMap.set(manifest.name, skillDir)
      }
      return true
    } catch (err) {
      logger.warn(`Failed to load skill from ${skillDir}: ${String(err)}`)
      return false
    }
  }

  /** Get a skill by name */
  get(name: string, skillDir?: string): InstalledSkill | undefined {
    return this.skills.find(
      (skill) =>
        skill.manifest.name === name &&
        (!skillDir || skill.skillDir === skillDir)
    )
  }

  /** Get all loaded skills */
  listAll(): InstalledSkill[] {
    return [...this.skills]
  }

  /** Get all loaded skills matching a name */
  findByName(name: string): InstalledSkill[] {
    return this.skills.filter((skill) => skill.manifest.name === name)
  }

  /** List all loaded skill names */
  list(): string[] {
    return Array.from(new Set(this.skills.map((skill) => skill.manifest.name)))
  }

  /** Return all skill directories being scanned */
  getSkillsDirs(): string[] {
    return [...this.skillsDirs]
  }

  /**
   * Return all valid skill directories that actually exist on the filesystem.
   */
  async getAvailableSkillsDirs(): Promise<string[]> {
    const available: string[] = []
    for (const dir of this.skillsDirs) {
      try {
        await fs.access(dir)
        available.push(dir)
      } catch {
        // ignore
      }
    }
    return available
  }

  /**
   * Return the primary skills directory (first configured dir).
   * Used by `skill_create` to know where to write new skills.
   */
  getSkillsDir(): string {
    const dir = this.skillsDirs[0]
    if (!dir) throw new Error('No skills directory configured')
    return dir
  }

  /**
   * Return a name → absolute skillDir path mapping.
   * Useful for Model tool calls that need to resolve a skill by name to its directory.
   */
  getSkillNamePathMap(): Record<string, string> {
    return Object.fromEntries(this.skillPathMap)
  }

  /**
   * Pick a small set of skills that are relevant to the current user message.
   * This avoids injecting every skill when a role is allowed to use "*" skills.
   */
  selectPromptSkills(skillNames: string[], query: string, limit = 1): string[] {
    const uniqueNames = Array.from(
      new Set(skillNames.flatMap((name) => (name === '*' ? this.list() : name)))
    )
    if (uniqueNames.length <= limit) return uniqueNames

    const q = query.trim().toLowerCase()
    if (!q) return []
    const queryTokens = q
      .split(/[^a-z0-9\u4e00-\u9fa5]+/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)

    const scored = uniqueNames
      .map((name) => {
        const skill = this.get(name)
        if (!skill) return { name, score: 0 }
        const { description, tags } = skill.manifest
        const haystack = [name, description, ...(tags ?? [])]
          .join(' ')
          .toLowerCase()
        let score = 0
        if (haystack.includes(q)) score += 100
        for (const token of queryTokens) {
          if (haystack.includes(token)) score += token.length
        }
        return { name, score }
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)

    return scored.slice(0, limit).map((item) => item.name)
  }

  /** Remove a skill from the in-memory registry without touching the filesystem */
  unload(name: string, skillDir?: string): boolean {
    const matches = this.findByName(name)
    if (!skillDir && matches.length !== 1) return false
    const before = this.skills.length
    this.skills = this.skills.filter(
      (skill) =>
        skill.manifest.name !== name ||
        (skillDir ? skill.skillDir !== skillDir : false)
    )
    if (this.skillPathMap.get(name) === skillDir || !skillDir) {
      this.skillPathMap.delete(name)
      const next = this.get(name)
      if (next) this.skillPathMap.set(name, next.skillDir)
    }
    return this.skills.length < before
  }

  /** Build the skill prompt context string for a list of skill names */
  buildPromptContext(skillNames: string[]): string {
    const parts: string[] = []
    for (const name of skillNames) {
      const skill = this.get(name)
      if (skill?.manifest.promptContext) {
        // Prepend the absolute skillDir so the Model can resolve all relative
        // file/script references correctly without path guessing.
        const header =
          `### Skill: ${skill.manifest.name}\n` +
          `> Skill directory (absolute path): \`${skill.skillDir}\`\n` +
          `> When running scripts or referencing files in this skill, always use the absolute path above as the base directory.`
        parts.push(`${header}\n\n${skill.manifest.promptContext}`)
      }
    }
    return parts.join('\n\n')
  }
}

import { getCurrentClawSetting } from '../utils/setting.js'

/** Default skill registry — loads user-installed skills from configured skill directories */
export const skillRegistry = new SkillRegistry(
  getCurrentClawSetting().skillDirs
)
