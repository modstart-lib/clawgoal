/**
 * 角色工作流共享工具函数
 *
 * 存放多个角色工作流（programer/coder、researcher 等）共用的逻辑，
 * 避免各工作流重复实现。
 */

import path from 'node:path'
import { safeJsonParse } from '../../../../backend/src/utils/json.js'
import type { AbstractWorkspaceHostController } from '../../workspaceHost/controller.js'
import {
  AWESOMEX_CONFIG_FILE,
  LEGACY_CLAWGOAL_CONFIG_FILE,
  type GitSpaceConfig,
  type GitRepoConfig,
  type ShellAiExecutor,
  forceCheckoutBranch,
  inferWorkspaceType,
  initializeGitRepo,
} from '../../../../backend/src/utils/git.js'

// ─── FileOps 接口（统一抽象文件操作，支持 local / remote 两种 runtime）─────

/**
 * 文件操作抽象接口，由 AbstractWorkspaceHostController 的对应方法提供实现。
 * 确保 ensureGitignoreForAwesomexConfig / ensureWorkspaceAgentsFile 等函数
 * 不直接操作本地文件系统，而是通过此抽象层统一调用。
 */
export interface WorkspaceHostFileOps {
  exists(filePath: string): Promise<boolean>
  readFile(filePath: string): Promise<{ content?: string; error?: string }>
  writeFile(
    filePath: string,
    content: string,
    append: boolean
  ): Promise<{ error?: string }>
}

/**
 * 从 AbstractWorkspaceHostController 提取文件操作接口
 */
export function fileOpsFromController(
  controller: AbstractWorkspaceHostController
): WorkspaceHostFileOps {
  return {
    exists: (filePath) => controller.exists(filePath),
    readFile: (filePath) => controller.readFile(filePath),
    writeFile: (filePath, content, append) =>
      controller.writeFile(filePath, content, append),
  }
}

// ─── Internal helpers ──────────────────────────────────────────────────

function buildWorkspaceAgentsContent(config: GitSpaceConfig): string {
  const isMulti = config.workspaceType === 'multiRepo'
  const repoLines = config.repos
    .map((repo) => `- \`${repo.name === '.' ? './' : `${repo.name}/`}\``)
    .join('\n')
  const lines: string[] = [
    '# 工作空间说明',
    '',
    '这是 Awesomex 程序员智能体使用的代码工作空间。执行任务前必须根据需求选择需要修改的仓库，不要默认修改所有仓库。',
    '',
    `> 工作空间类型：${isMulti ? '多仓库（multiRepo）' : '单仓库（singleRepo）'}`,
    '',
    '## 当前仓库',
    '',
    repoLines || '- `./`',
    '',
    '## 工作规则',
    '',
    '- 修改某个仓库前，先阅读该仓库内的 `AGENTS.md`（如果存在）。',
    '- 只在相关仓库内工作，不要在无关仓库留下格式化、依赖安装或临时文件改动。',
    '- 如果任务涉及多个仓库，分别确认每个仓库的规则和测试方式。',
    '- 开发完成后执行相关测试；如果测试无法执行，需要说明原因。',
    '',
  ]
  return lines.join('\n')
}

async function ensureWorkspaceAgentsFile(
  gitspace: string,
  config: GitSpaceConfig,
  fileOps: WorkspaceHostFileOps
): Promise<void> {
  const content = buildWorkspaceAgentsContent(config)
  const filePath = path.join(gitspace, 'AGENTS.md')
  const exists = await fileOps.exists(filePath)
  if (!exists) {
    await fileOps.writeFile(filePath, content, false)
  }
}

/**
 * 单仓库模式下，在 .gitignore 中排除 clawgoal.json，避免追踪到项目代码。
 *
 * 处理要点：
 * - 文件不存在时自动创建
 * - 已存在条目时跳过（避免重复）
 * - 文件末尾缺少换行时自动补全再追加（避免语法错误）
 *
 * 统一通过 fileOps 抽象操作，不直接读写本地文件系统。
 */
async function ensureGitignoreForAwesomexConfig(
  gitspace: string,
  config: GitSpaceConfig,
  fileOps: WorkspaceHostFileOps
): Promise<void> {
  if (config.workspaceType !== 'singleRepo') return

  const gitignorePath = path.join(gitspace, '.gitignore')
  const entry = `/${AWESOMEX_CONFIG_FILE}`

  const exists = await fileOps.exists(gitignorePath)
  if (!exists) {
    await fileOps.writeFile(gitignorePath, entry + '\n', false)
    return
  }

  const { content, error } = await fileOps.readFile(gitignorePath)
  if (error || content === undefined) return

  const lines = content.split('\n')
  if (lines.some((l) => l.trim() === entry)) return

  // 文件末尾缺少换行时先补换行再追加
  const newContent =
    content.length > 0 && !content.endsWith('\n')
      ? content + '\n' + entry + '\n'
      : content + entry + '\n'

  await fileOps.writeFile(gitignorePath, newContent, false)
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function parseShellLines(output: string): string[] {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== 'Command executed successfully. (No output)')
    .filter(Boolean)
}

function normalizeShellOutput(output: string): string {
  const trimmed = output.trim()
  return trimmed === 'Command executed successfully. (No output)' ? '' : trimmed
}

function isValidBranchName(branch: string | undefined): branch is string {
  if (!branch) return false
  if (branch === 'Command executed successfully. (No output)') return false
  return /^[A-Za-z0-9._/-]+$/.test(branch)
}

async function isHostGitRepo(
  repoPath: string,
  run: ShellAiExecutor
): Promise<boolean> {
  const out = await run(
    `[ -d ${shellQuote(path.join(repoPath, '.git'))} ] && echo yes || true`,
    '/'
  )
  return parseShellLines(out).includes('yes')
}

async function detectHostMainBranch(
  repoPath: string,
  run: ShellAiExecutor
): Promise<string> {
  const repo = shellQuote(repoPath)
  const fromOrigin = normalizeShellOutput(
    await run(
      `git -C ${repo} symbolic-ref refs/remotes/origin/HEAD 2>/dev/null | sed 's|refs/remotes/origin/||'`,
      '/'
    )
  )
  if (fromOrigin) return fromOrigin

  const branches = parseShellLines(
    await run(
      `git -C ${repo} branch --format='%(refname:short)' 2>/dev/null`,
      '/'
    )
  )
  if (branches.includes('main')) return 'main'
  if (branches.includes('master')) return 'master'

  const current = normalizeShellOutput(
    await run(`git -C ${repo} rev-parse --abbrev-ref HEAD 2>/dev/null`, '/')
  )
  return current || 'main'
}

async function scanHostSubRepos(
  gitspace: string,
  run: ShellAiExecutor
): Promise<GitRepoConfig[]> {
  if (await isHostGitRepo(gitspace, run)) {
    return [
      { name: '.', mainBranch: await detectHostMainBranch(gitspace, run) },
    ]
  }

  const out = await run(
    `find ${shellQuote(gitspace)} -mindepth 1 -maxdepth 1 -type d -exec test -d '{}/.git' ';' -print 2>/dev/null`,
    '/'
  )
  const repos: GitRepoConfig[] = []
  for (const repoPath of parseShellLines(out)) {
    repos.push({
      name: path.basename(repoPath),
      mainBranch: await detectHostMainBranch(repoPath, run),
    })
  }
  repos.sort((left, right) => left.name.localeCompare(right.name))
  return repos
}

async function writeHostGitSpaceConfig(
  configPath: string,
  config: GitSpaceConfig,
  fileOps: WorkspaceHostFileOps
): Promise<void> {
  const result = await fileOps.writeFile(
    configPath,
    JSON.stringify(config, null, 2) + '\n',
    false
  )
  if (result.error) throw new Error(result.error)
}

async function readHostGitSpaceConfig(
  configPath: string,
  fileOps: WorkspaceHostFileOps,
  parseLabel: string
): Promise<GitSpaceConfig> {
  const { content, error } = await fileOps.readFile(configPath)
  if (error || content === undefined) {
    throw new Error(error || `无法读取 ${configPath}`)
  }
  return safeJsonParse(
    content,
    {} as GitSpaceConfig,
    parseLabel
  ) as GitSpaceConfig
}

async function readOrCreateHostAwesomexConfig(
  gitspace: string,
  configPath: string,
  run: ShellAiExecutor,
  fileOps: WorkspaceHostFileOps
): Promise<GitSpaceConfig> {
  let config: GitSpaceConfig
  let needsRewrite = false

  if (!(await fileOps.exists(configPath))) {
    const legacyPath = path.join(gitspace, LEGACY_CLAWGOAL_CONFIG_FILE)
    if (
      path.basename(configPath) === AWESOMEX_CONFIG_FILE &&
      (await fileOps.exists(legacyPath))
    ) {
      config = await readHostGitSpaceConfig(
        legacyPath,
        fileOps,
        'git.legacyConfig'
      )
      if (!Array.isArray(config.repos)) {
        throw new Error(
          `${LEGACY_CLAWGOAL_CONFIG_FILE} 格式错误：缺少 repos 数组`
        )
      }
      config.workspaceType = inferWorkspaceType(config.repos)
      await writeHostGitSpaceConfig(configPath, config, fileOps)
    } else {
      const repos = await scanHostSubRepos(gitspace, run)
      if (repos.length === 0) {
        throw new Error(
          `${AWESOMEX_CONFIG_FILE} 创建失败：${gitspace} 不是 git 仓库，且一级子目录中没有识别到 git 仓库。`
        )
      }
      config = {
        workspaceType: inferWorkspaceType(repos),
        repos,
      }
      await writeHostGitSpaceConfig(configPath, config, fileOps)
    }
  } else {
    try {
      config = await readHostGitSpaceConfig(configPath, fileOps, 'git.config')
    } catch {
      throw new Error(
        `${AWESOMEX_CONFIG_FILE} 解析失败，请检查 ${configPath} 的格式`
      )
    }
    if (!Array.isArray(config.repos)) {
      throw new Error(`${AWESOMEX_CONFIG_FILE} 格式错误：缺少 repos 数组`)
    }
    if (!config.workspaceType) {
      config.workspaceType = inferWorkspaceType(config.repos)
      needsRewrite = true
    }
  }

  if (config.workspaceType === 'multiRepo') {
    const before = config.repos.length
    config.repos = config.repos.filter((repo) => repo.name !== '.')
    if (config.repos.length !== before) needsRewrite = true
  }

  if (needsRewrite) {
    await writeHostGitSpaceConfig(configPath, config, fileOps)
  }

  for (const repo of config.repos) {
    const repoPath = path.join(gitspace, repo.name)
    if (!(await isHostGitRepo(repoPath, run))) {
      throw new Error(
        `${AWESOMEX_CONFIG_FILE} 配置错误：仓库 "${repo.name}" 在 ${repoPath} 不是 git 仓库。` +
          `请执行 git init && git add -A && git commit -m "init"，或从 ${AWESOMEX_CONFIG_FILE} 中移除。`
      )
    }
    if (!isValidBranchName(repo.mainBranch)) {
      repo.mainBranch = await detectHostMainBranch(repoPath, run)
      needsRewrite = true
    }
  }

  const declaredNames = new Set(config.repos.map((repo) => repo.name))
  const scanned = await scanHostSubRepos(gitspace, run)
  const missing = scanned.filter(
    (repo) =>
      !declaredNames.has(repo.name) &&
      (config.workspaceType !== 'multiRepo' || repo.name !== '.')
  )
  if (missing.length > 0) {
    config.repos.push(...missing)
    needsRewrite = true
  }

  if (config.repos.length === 0) {
    throw new Error(
      `${AWESOMEX_CONFIG_FILE} 中 repos 为空，gitspace "${gitspace}" 没有配置任何仓库。`
    )
  }

  if (needsRewrite) {
    await writeHostGitSpaceConfig(configPath, config, fileOps)
  }

  return config
}

// ─── Public API ────────────────────────────────────────────────────────

/**
 * 初始化工作空间：扫描仓库并生成/补全 clawgoal.json、
 * 创建 AGENTS.md、初始化各 git 仓库并切到主分支。
 *
 * 适用于所有需要 workspaceHost 操作的工作流（programer/coder、researcher 等），
 * 避免每个工作流重复实现仓库扫描和初始化逻辑。
 *
 * @param gitspace - 工作空间根目录路径
 * @param run      - Shell 执行器（由调用方注入，支持 local / remote）
 * @returns 解析后的 GitSpaceConfig
 */
export async function workspaceHostPrepare(
  gitspace: string,
  run: ShellAiExecutor,
  fileOps: WorkspaceHostFileOps
): Promise<GitSpaceConfig> {
  const exists = await fileOps.exists(gitspace)
  if (!exists) {
    throw new Error(`工作路径不存在：${gitspace}`)
  }

  const configPath = path.join(gitspace, AWESOMEX_CONFIG_FILE)
  const config = await readOrCreateHostAwesomexConfig(
    gitspace,
    configPath,
    run,
    fileOps
  )
  await ensureGitignoreForAwesomexConfig(gitspace, config, fileOps)
  await ensureWorkspaceAgentsFile(gitspace, config, fileOps)

  for (const repo of config.repos) {
    const repoPath = path.join(gitspace, repo.name)
    await initializeGitRepo(repoPath, repo.mainBranch, run)
    await forceCheckoutBranch(repoPath, repo.mainBranch, run)
  }

  return config
}
