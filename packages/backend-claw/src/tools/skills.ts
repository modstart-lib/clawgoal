/**
 * skills_search tool: indexes all local skills into a full-text search bucket (FTS5),
 * then searches by keyword and returns metadata + path.
 *
 * Bucket path: data/db/bucket_Skill.db  (auto-created)
 */

import { SqliteTextBucket } from '../../../backend/src/storage/bucket/index.js'
import { skillRegistry } from '../skills/index.js'
import type { ToolDefinition, ToolResult } from '../types/index.js'

// ─── Singleton bucket ────────────────────────────────────────────────────────

const skillBucket = new SqliteTextBucket('Skill')

// ─── Types ────────────────────────────────────────────────────────────────────

type SkillSearchItem = {
  name: string
  version: string
  description: string
  tags: string[]
  skillDir: string
}

// ─── Sync all local skills to bucket ──────────────────────────────────────────

async function syncSkillsToBucket(): Promise<void> {
  const skills = skillRegistry.listAll()
  await skillBucket.clear()
  if (skills.length === 0) return

  await skillBucket.putBatch(
    skills.map((s) => {
      const { name, description, tags } = s.manifest
      // Searchable text = name + description + tags
      const content = [name, description, ...(tags ?? [])].join(' ')
      return {
        scope: `${name}:${s.skillDir}`,
        content,
        metadata: {
          name,
          version: s.manifest.version ?? '',
          description,
          skillDir: s.skillDir,
          tags: tags ?? [],
          requiredTools: s.manifest.requiredTools ?? [],
        },
      }
    })
  )
}

// ─── Format helpers ───────────────────────────────────────────────────────────

function formatTable(
  items: SkillSearchItem[],
  header: string
): { output: string; skills: SkillSearchItem[] } {
  if (items.length === 0) {
    return {
      output: '暂时没有任何技能。',
      skills: [],
    }
  }
  const cell = (v: string) => v.replace(/\|/g, '\\|').replace(/\n/g, ' ') || '-'
  const h = '| name | version | description | tags | skillDir |'
  const sep = '|---|---|---|---|---|'
  const rows = items.map(
    (s) =>
      `| ${cell(s.name)} | ${s.version || '-'} | ${cell(s.description)} | ${cell(s.tags.join(', ') || '-')} | ${cell(s.skillDir)} |`
  )
  return {
    output: [header, '', h, sep, ...rows].join('\n'),
    skills: items,
  }
}

// ─── skills_search ────────────────────────────────────────────────────────────

async function skillsSearch(args: { query?: string }): Promise<ToolResult> {
  // Sync local skills to bucket before searching (fast FTS5 batch insert)
  await syncSkillsToBucket()

  const query = (args.query ?? '').trim()

  if (!query) {
    const records = skillRegistry.listAll()
    const items: SkillSearchItem[] = records.map((s) => {
      const { name, version, description, tags } = s.manifest
      return {
        name,
        version: version ?? '',
        description: description ?? '',
        tags: tags ?? [],
        skillDir: s.skillDir,
      }
    })
    const { output, skills } = formatTable(
      items,
      `全部 Skill（${items.length} 个）：`
    )
    return {
      success: true,
      output,
      meta: {
        kind: 'skills_search',
        query,
        count: skills.length,
        skills,
        message: `共找到 ${skills.length} 个 Skill。`,
      },
    }
  }

  // FTS5 full-text search (BM25 ranked)
  const results = await skillBucket.search(query, 8)

  if (results.length === 0) {
    return {
      success: true,
      output: `没有找到与「${query}」相关的 Skill。`,
      meta: {
        kind: 'skills_search',
        query,
        count: 0,
        skills: [],
        message: `没有找到与「${query}」相关的 Skill。`,
      },
    }
  }

  const items: SkillSearchItem[] = results.map((r) => {
    const m = r.metadata as Record<string, unknown>
    return {
      name: String(m['name'] ?? r.scope),
      version: String(m['version'] ?? ''),
      description: String(m['description'] ?? ''),
      tags: Array.isArray(m['tags']) ? (m['tags'] as string[]) : [],
      skillDir: String(m['skillDir'] ?? ''),
    }
  })

  const { output, skills } = formatTable(
    items,
    `搜索「${query}」，共找到 ${items.length} 个匹配 Skill：`
  )
  return {
    success: true,
    output,
    meta: {
      kind: 'skills_search',
      query,
      count: skills.length,
      skills,
      message: `${output}`,
    },
  }
}

export const skillsSearchDefinition: ToolDefinition = {
  name: 'skills_search',
  description:
    'Find available agent skills by keyword. Omit query to list all.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Search keyword (omit to list all)',
      },
    },
    required: [],
  },
}

export async function skillsSearchTool(args: {
  query?: string
}): Promise<ToolResult> {
  return skillsSearch(args)
}
