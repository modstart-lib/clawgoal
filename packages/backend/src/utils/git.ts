/**
 * Git 通用工具函数
 *
 * 封装仓库判断、分支管理、diff 收集、合并等 git 操作。
 * 支持 local（exec async）和 remote runtime（WebSocket）两种执行方式。
 */

import { promises as fs, existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { getModelConfigList } from './setting.js'
import { modelCall } from '../model/model/index.js'
import { safeJsonParse } from './json.js'

const execFileAsync = promisify(execFile)

// ─── Types ────────────────────────────────────────────────────────────────────

export interface GitRepoConfig {
  name: string
  mainBranch: string
}

export interface GitSpaceConfig {
  /** 工作空间类型：singleRepo（单仓库）| multiRepo（多仓库） */
  workspaceType: 'singleRepo' | 'multiRepo'
  repos: GitRepoConfig[]
}

/** 根据 repos 列表推断 workspaceType */
export function inferWorkspaceType(
  repos: GitRepoConfig[]
): 'singleRepo' | 'multiRepo' {
  if (repos.length === 0) return 'singleRepo'
  return repos.some((r) => r.name === '.') ? 'singleRepo' : 'multiRepo'
}

/** shell 执行函数，由调用方注入（支持 local / remote 两种 runtime） */
export type ShellRunner = (command: string, cwd: string) => Promise<string>
export type ShellAiExecutor = ShellRunner

export const AWESOMEX_CONFIG_FILE = 'clawgoal.json'
export const LEGACY_CLAWGOAL_CONFIG_FILE = 'clawgoal.json'

/** 默认 git 提交用户名 */
export const DEFAULT_GIT_USER_NAME = 'ClawGoal'
/** 默认 git 提交邮箱 */
export const DEFAULT_GIT_USER_EMAIL = 'agent@clawgoal.com'

const EMPTY_SHELL_OUTPUT_MESSAGE = 'Command executed successfully. (No output)'

// ─── Git 身份环境变量助手 ─────────────────────────────────────────────────────

/** 对 shell 字符串做安全处理，纯安全字符不做引号包裹（同时兼容 POSIX sh 和 Windows cmd） */
function shellQuote(value: string): string {
  // 仅含安全字符时无需引号，同时兼容 sh 和 cmd 的解析规则
  if (/^[a-zA-Z0-9@._+\-]+$/.test(value)) return value
  // 含特殊字符时使用 POSIX 单引号转义（sh -c 环境）；cmd 下单引号会透传至 git，git 可正常处理
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function normalizeShellOutput(output: string): string {
  const trimmed = output.trim()
  return trimmed === EMPTY_SHELL_OUTPUT_MESSAGE ? '' : trimmed
}

function isValidBranchName(branch: string | undefined): branch is string {
  if (!branch) return false
  if (branch === EMPTY_SHELL_OUTPUT_MESSAGE) return false
  return /^[A-Za-z0-9._/-]+$/.test(branch)
}

/**
 * 构建 git 身份配置选项
 * 使用 git -c 参数（而非 export 环境变量），临时覆盖提交身份（不修改仓库 git config）。
 * 跨平台兼容：git -c 由 git 自身解析，不依赖 shell 语法（同时适用于 sh -c 和 cmd /c）。
 */
export function buildGitIdentityEnv(
  gitUserName: string,
  gitUserEmail: string
): string {
  return [
    `-c author.name=${shellQuote(gitUserName)}`,
    `-c author.email=${shellQuote(gitUserEmail)}`,
    `-c committer.name=${shellQuote(gitUserName)}`,
    `-c committer.email=${shellQuote(gitUserEmail)}`,
  ].join(' ')
}

/**
 * 在 git 命令前拼接身份配置选项
 * 跨平台兼容，不依赖 shell export 语法。
 * 示例：git -c author.name='X' -c author.email='Y' -c committer.name='X' -c committer.email='Y' -C "path" commit -m "msg"
 */
export function buildGitCommand(
  command: string,
  gitUserName: string,
  gitUserEmail: string
): string {
  const opts = buildGitIdentityEnv(gitUserName, gitUserEmail)
  // 在第一个 "git " 后插入 -c 选项
  return command.replace(/^git /, `git ${opts} `)
}

// ─── 本地 shell 异步执行器 ────────────────────────────────────────────────────

/** 创建本地 async execFile 执行器（自动适配平台 shell） */
export function createLocalShellRunner(): ShellRunner {
  return async (command: string, cwd: string) => {
    try {
      const isWin = process.platform === 'win32'
      const shell = isWin ? 'cmd' : 'sh'
      const shellArgs = isWin ? ['/c', command] : ['-c', command]
      const { stdout, stderr } = await execFileAsync(shell, shellArgs, {
        cwd,
        encoding: 'utf8',
        timeout: 60_000,
        maxBuffer: 20 * 1024 * 1024,
      })
      return (stdout ?? '') + (stderr ?? '')
    } catch (err: any) {
      return (err.stdout ?? '') + (err.stderr ?? '')
    }
  }
}

// ─── 仓库检测 ─────────────────────────────────────────────────────────────────

/** 判断路径是否是一个 git 仓库（.git 目录存在即可） */
export async function isGitRepo(repoPath: string): Promise<boolean> {
  try {
    await fs.access(path.join(repoPath, '.git'))
    return true
  } catch {
    return false
  }
}

/** 检测仓库的主分支名（main / master / 当前分支） */
export async function detectMainBranch(repoPath: string): Promise<string> {
  try {
    const { stdout: fromOrigin } = await execFileAsync(
      'sh',
      [
        '-c',
        `git -C "${repoPath}" symbolic-ref refs/remotes/origin/HEAD 2>/dev/null | sed 's|refs/remotes/origin/||'`,
      ],
      { encoding: 'utf8', timeout: 5_000 }
    )
    const branch = normalizeShellOutput(fromOrigin)
    if (branch) return branch
  } catch {
    /* ignore */
  }

  try {
    const { stdout } = await execFileAsync(
      'sh',
      [
        '-c',
        `git -C "${repoPath}" branch --format='%(refname:short)' 2>/dev/null`,
      ],
      { encoding: 'utf8', timeout: 5_000 }
    )
    const branches = stdout
      .replaceAll(EMPTY_SHELL_OUTPUT_MESSAGE, '')
      .trim()
      .split('\n')
      .map((b) => b.trim())
      .filter(Boolean)
    if (branches.includes('main')) return 'main'
    if (branches.includes('master')) return 'master'
  } catch {
    /* ignore */
  }

  try {
    const { stdout } = await execFileAsync(
      'sh',
      ['-c', `git -C "${repoPath}" rev-parse --abbrev-ref HEAD 2>/dev/null`],
      { encoding: 'utf8', timeout: 5_000 }
    )
    return normalizeShellOutput(stdout) || 'main'
  } catch {
    return 'main'
  }
}

/** 扫描目录下所有独立 git 子仓库 */
export async function scanSubRepos(
  gitspacePath: string
): Promise<GitRepoConfig[]> {
  if (await isGitRepo(gitspacePath)) {
    return [{ name: '.', mainBranch: await detectMainBranch(gitspacePath) }]
  }

  const found: GitRepoConfig[] = []
  try {
    const entries = await fs.readdir(gitspacePath, { withFileTypes: true })
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const repoPath = path.join(gitspacePath, e.name)
      if (!(await isGitRepo(repoPath))) continue
      found.push({ name: e.name, mainBranch: await detectMainBranch(repoPath) })
    }
  } catch {
    /* non-critical */
  }
  found.sort((left, right) => left.name.localeCompare(right.name))
  return found
}

// ─── 分支操作 ─────────────────────────────────────────────────────────────────

/**
 * 调用大模型根据任务描述生成语义化 feature 名称
 * 返回纯小写英文 + 连字符，最长 20 字符
 */
export async function generateFeatureName(
  taskText: string,
  tenantId: number,
  userId: number
): Promise<string> {
  try {
    const result = await modelCall({
      tenantId,
      userId,
      biz: 'Claw',
      bizId: 'git-branch',
      modelConfigList: await getModelConfigList(userId, tenantId, 'default'),
      systemPrompt:
        'You are a git branch naming assistant. Generate a concise feature name for a git branch based on the task description. Rules: lowercase letters and hyphens only, no spaces, max 20 characters, no prefix like "feat-" or "feature-", just the core concept. Return only the feature name, nothing else.',
      userPrompt: taskText.slice(0, 300),
      temperature: 0.2,
      maxRetry: 2,
      maxTokens: 20,
    })
    const raw = (result.type === 'text' ? result.content : '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 20)
    return raw || 'changes'
  } catch {
    return 'changes'
  }
}

/**
 * 根据 diff/摘要生成语义化提交信息。
 * 返回 Conventional Commit 风格的一行短消息。
 */
export async function generateCommitMessage(
  input: string,
  tenantId: number,
  userId: number
): Promise<string> {
  try {
    const result = await modelCall({
      tenantId,
      userId,
      biz: 'Claw',
      bizId: 'git-commit',
      modelConfigList: await getModelConfigList(userId, tenantId, 'default'),
      systemPrompt:
        'You are a git commit message assistant. Generate one concise Conventional Commit message based on the code diff and summary. Rules: one line only, English, max 72 chars, no markdown, no quotes. Prefer feat/fix/refactor/test/docs/chore.',
      userPrompt: input.slice(0, 6000),
      temperature: 0.2,
      maxRetry: 2,
      maxTokens: 40,
    })
    const raw = (result.type === 'text' ? result.content : '')
      .trim()
      .split('\n')[0]
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/\s+/g, ' ')
      .slice(0, 72)
    if (
      /^(feat|fix|refactor|test|docs|chore|perf|style|build|ci)(\(.+\))?: .+/i.test(
        raw
      )
    ) {
      return raw
    }
    return raw
      ? `feat: ${raw.replace(/^feat:\s*/i, '')}`.slice(0, 72)
      : 'feat: apply code changes'
  } catch {
    return 'feat: apply code changes'
  }
}

/** 生成带时间戳的分支名：agent/{prefix}_{YYYYMMDDHHMMSS}_{feature} */
export function buildBranchName(prefix: string, feature: string): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `agent/${prefix}_${ts}_${feature}`
}

/**
 * 强制切到指定分支并恢复干净状态（reset --hard HEAD + clean -fdx），
 * 然后从远程拉取最新代码（git pull），确保开发前始终基于最新主分支。
 * 若当前不在目标分支，打印日志
 */
export async function forceCheckoutBranch(
  repoPath: string,
  branch: string,
  run: ShellRunner
): Promise<void> {
  const currentBranch = (
    await run(
      `git -C "${repoPath}" rev-parse --abbrev-ref HEAD 2>/dev/null`,
      repoPath
    )
  ).trim()
  if (currentBranch !== branch) {
    console.log(
      `[git] 🔧 ${path.basename(repoPath)}: 当前分支 "${currentBranch}" → 切回 ${branch}`
    )
  }
  // 先清理任何残留的 merge/rebase 状态，确保 checkout 能成功
  await run(
    `git -C "${repoPath}" merge --abort 2>/dev/null || true; git -C "${repoPath}" rebase --abort 2>/dev/null || true; git -C "${repoPath}" reset --hard HEAD 2>/dev/null || true; git -C "${repoPath}" clean -fdx 2>/dev/null || true`,
    repoPath
  ).catch(() => {})
  await run(
    `git -C "${repoPath}" checkout -f ${branch} 2>/dev/null || true`,
    repoPath
  )
  const checkedBranch = (
    await run(
      `git -C "${repoPath}" rev-parse --abbrev-ref HEAD 2>/dev/null`,
      repoPath
    )
  ).trim()
  if (checkedBranch !== branch) {
    console.log(
      `[git] ⚠️ ${path.basename(repoPath)}: checkout 后仍在 "${checkedBranch}"，目标分支 ${branch}`
    )
  }
  await run(
    `git -C "${repoPath}" reset --hard HEAD && git -C "${repoPath}" clean -fdx`,
    repoPath
  )
  // 从远程同步最新主分支（有远程时拉取，无远程时跳过）
  const pullOut = (
    await run(
      `git -C "${repoPath}" pull origin ${branch} 2>&1 || echo 'no-remote'`,
      repoPath
    )
  ).trim()
  if (pullOut !== 'no-remote' && !pullOut.includes('fatal')) {
    console.log(
      `[git] 🔄 ${path.basename(repoPath)}: 已从远程同步 ${branch} (${pullOut.split('\n').pop()?.trim()})`
    )
  }
  const headLog = (
    await run(`git -C "${repoPath}" log --oneline -1 2>/dev/null`, repoPath)
  ).trim()
  console.log(
    `[git] ✅ ${path.basename(repoPath)}: 已恢复到 ${branch} 最新状态 (${headLog})`
  )
}

/**
 * 从当前所在分支切出新开发分支
 * 若同名分支已存在则先删除
 */
export async function createDevBranch(
  repoPath: string,
  devBranch: string,
  run: ShellRunner,
  baseBranch?: string
): Promise<void> {
  if (baseBranch) {
    console.log(
      `[git] 🌱 ${path.basename(repoPath)}: 准备从 ${baseBranch} 创建 ${devBranch}`
    )
    await forceCheckoutBranch(repoPath, baseBranch, run)
  }
  await run(
    `git -C "${repoPath}" branch -D "${devBranch}" 2>/dev/null || true`,
    repoPath
  )
  await run(`git -C "${repoPath}" checkout -b "${devBranch}"`, repoPath)
  console.log(
    `[git] 🌿 ${path.basename(repoPath)}: 已切出开发分支 ${devBranch}`
  )
}

/** 初始化 git 仓库，确保有主分支和首个 commit */
export async function initializeGitRepo(
  repoPath: string,
  mainBranch: string,
  run: ShellRunner
): Promise<void> {
  const hasGit = (
    await run(`test -d "${repoPath}/.git" && echo yes || echo no`, repoPath)
  ).trim()
  if (hasGit !== 'yes') {
    await run(`git -C "${repoPath}" init -b "${mainBranch}"`, repoPath)
  }
  await run(
    `git -C "${repoPath}" config user.name >/dev/null 2>&1 || git -C "${repoPath}" config user.name "${DEFAULT_GIT_USER_NAME}"`,
    repoPath
  )
  await run(
    `git -C "${repoPath}" config user.email >/dev/null 2>&1 || git -C "${repoPath}" config user.email "${DEFAULT_GIT_USER_EMAIL}"`,
    repoPath
  )
  const hasHead = (
    await run(
      `git -C "${repoPath}" rev-parse --verify HEAD >/dev/null 2>&1 && echo yes || echo no`,
      repoPath
    )
  ).trim()
  if (hasHead !== 'yes') {
    await run(`git -C "${repoPath}" checkout -B "${mainBranch}"`, repoPath)
    await run(
      `git -C "${repoPath}" commit --allow-empty -m "chore: initialize work tree"`,
      repoPath
    )
  }
}

// ─── Diff 收集 ────────────────────────────────────────────────────────────────

/**
 * 收集开发分支相对于主分支的 diff
 * 若开发分支有未提交变更，先自动 commit 后再 diff
 */
export async function collectBranchDiff(
  repoPath: string,
  mainBranch: string,
  devBranch: string,
  run: ShellRunner,
  gitUserName: string = DEFAULT_GIT_USER_NAME,
  gitUserEmail: string = DEFAULT_GIT_USER_EMAIL
): Promise<string> {
  await run(
    `git -C "${repoPath}" checkout ${devBranch} 2>/dev/null || true`,
    repoPath
  )
  const statusOut = (
    await run(`git -C "${repoPath}" status --porcelain`, repoPath)
  ).trim()
  if (statusOut) {
    await run(`git -C "${repoPath}" add -A`, repoPath)
    await run(
      buildGitCommand(
        `git -C "${repoPath}" commit -m "feat: coder changes"`,
        gitUserName,
        gitUserEmail
      ),
      repoPath
    )
  }
  return (
    await run(
      `git -C "${repoPath}" diff --binary --no-color ${mainBranch}...${devBranch}`,
      repoPath
    )
  ).trim()
}

// ─── 合并 ─────────────────────────────────────────────────────────────────────

/**
 * 将开发分支 squash merge 到主分支，并创建 commit
 * 合并成功后只推送主分支到远程，开发分支仅保留在本地
 */
export async function squashMergeBranch(
  repoPath: string,
  mainBranch: string,
  devBranch: string,
  commitMessage: string,
  run: ShellRunner,
  gitUserName: string = DEFAULT_GIT_USER_NAME,
  gitUserEmail: string = DEFAULT_GIT_USER_EMAIL
): Promise<{ success: boolean; output: string; isConflict: boolean }> {
  try {
    // 先清理任何残留的 merge/rebase 状态，确保仓库干净
    await forceCheckoutBranch(repoPath, mainBranch, run)
    const mergeOut = await run(
      `git -C "${repoPath}" merge --squash ${devBranch}`,
      repoPath
    )
    if (
      mergeOut.includes('CONFLICT') ||
      mergeOut.includes('Automatic merge failed')
    ) {
      // abort the failed merge to leave the repo in a clean state
      await run(
        `git -C "${repoPath}" merge --abort 2>/dev/null || git -C "${repoPath}" reset --hard HEAD`,
        repoPath
      ).catch(() => {})
      return { success: false, output: mergeOut, isConflict: true }
    }
    await run(
      buildGitCommand(
        `git -C "${repoPath}" commit -m "${commitMessage.replace(/"/g, "'")}"`,
        gitUserName,
        gitUserEmail
      ),
      repoPath
    )

    // 推送主分支
    const mainPushOut = (
      await run(
        `git -C "${repoPath}" push -u origin ${mainBranch} 2>&1 || echo 'no-remote'`,
        repoPath
      )
    ).trim()
    const hasRemote =
      mainPushOut !== 'no-remote' &&
      !mainPushOut.includes('fatal') &&
      !mainPushOut.includes('error')
    const mainPushStatus =
      mainPushOut === 'no-remote'
        ? '本地，无远程'
        : hasRemote
          ? '已推送'
          : `推送失败：${mainPushOut}`

    // 开发分支仅保留在本地，不推送到远程
    console.log(
      `[git] 📤 ${path.basename(repoPath)}: main=${mainPushStatus}, devBranch=仅本地保留`
    )
    return {
      success: true,
      output: `${devBranch} → ${mainBranch}（main:${mainPushStatus}）`,
      isConflict: false,
    }
  } catch (err) {
    await run(
      `git -C "${repoPath}" merge --abort 2>/dev/null || true; git -C "${repoPath}" checkout ${mainBranch} 2>/dev/null; git -C "${repoPath}" reset --hard HEAD; git -C "${repoPath}" clean -fdx`,
      repoPath
    ).catch(() => {})
    const errMsg = String(err)
    return {
      success: false,
      output: errMsg,
      isConflict: errMsg.includes('CONFLICT'),
    }
  }
}

// ─── GitSpace 配置管理 ────────────────────────────────────────────────────────

async function writeGitSpaceConfig(
  configPath: string,
  config: GitSpaceConfig
): Promise<void> {
  await fs.writeFile(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8')
}

/**
 * 读取或生成 clawgoal.json，并验证所有仓库有效
 * 若仓库存在但不在配置中，自动补全
 */
export async function readOrCreateAwesomexConfig(
  gitspacePath: string,
  configPath: string
): Promise<GitSpaceConfig> {
  let config: GitSpaceConfig
  let needsRewrite = false

  if (!existsSync(configPath)) {
    const legacyPath = path.join(gitspacePath, LEGACY_CLAWGOAL_CONFIG_FILE)
    if (
      path.basename(configPath) === AWESOMEX_CONFIG_FILE &&
      existsSync(legacyPath)
    ) {
      // 从旧版 clawgoal.json 迁移
      config = safeJsonParse(
        await fs.readFile(legacyPath, 'utf8'),
        {} as GitSpaceConfig,
        'git.legacyConfig'
      ) as GitSpaceConfig
      if (!Array.isArray(config.repos)) {
        throw new Error(
          `${LEGACY_CLAWGOAL_CONFIG_FILE} 格式错误：缺少 repos 数组`
        )
      }
      config.workspaceType = inferWorkspaceType(config.repos)
      await writeGitSpaceConfig(configPath, config)
    } else {
      // 全新创建
      const repos = await scanSubRepos(gitspacePath)
      if (repos.length === 0) {
        throw new Error(
          `${AWESOMEX_CONFIG_FILE} 创建失败：${gitspacePath} 不是 git 仓库，且一级子目录中没有识别到 git 仓库。`
        )
      }
      config = {
        workspaceType: inferWorkspaceType(repos),
        repos,
      }
      await writeGitSpaceConfig(configPath, config)
    }
  } else {
    // 读取已有配置
    try {
      config = safeJsonParse(
        await fs.readFile(configPath, 'utf8'),
        {} as GitSpaceConfig,
        'git.config'
      ) as GitSpaceConfig
    } catch {
      throw new Error(
        `${AWESOMEX_CONFIG_FILE} 解析失败，请检查 ${configPath} 的格式`
      )
    }
    if (!Array.isArray(config.repos)) {
      throw new Error(`${AWESOMEX_CONFIG_FILE} 格式错误：缺少 repos 数组`)
    }
    // 向后兼容：旧配置没有 workspaceType 时自动推断
    if (!config.workspaceType) {
      config.workspaceType = inferWorkspaceType(config.repos)
      needsRewrite = true
    }
  }

  // 多仓库模式下，确保没有 '.' 条目
  if (config.workspaceType === 'multiRepo') {
    const before = config.repos.length
    config.repos = config.repos.filter((r) => r.name !== '.')
    if (config.repos.length !== before) {
      needsRewrite = true
    }
  }

  // 需要重写时写回（自动补全 workspaceType 或清理多余条目）
  if (needsRewrite) {
    await writeGitSpaceConfig(configPath, config)
  }

  // 验证已声明的仓库
  for (const repo of config.repos) {
    const repoPath = path.join(gitspacePath, repo.name)
    if (!(await isGitRepo(repoPath))) {
      throw new Error(
        `${AWESOMEX_CONFIG_FILE} 配置错误：仓库 "${repo.name}" 在 ${repoPath} 不是 git 仓库。` +
          `请执行 git init && git add -A && git commit -m "init"，或从 ${AWESOMEX_CONFIG_FILE} 中移除。`
      )
    }
    if (!isValidBranchName(repo.mainBranch)) {
      repo.mainBranch = await detectMainBranch(repoPath)
      needsRewrite = true
    }
  }

  // 补全未声明的仓库（多仓库模式下排除 gitspace 自身）
  const declaredNames = new Set(config.repos.map((r) => r.name))
  const scanned = await scanSubRepos(gitspacePath)
  const missing = scanned.filter(
    (r) =>
      !declaredNames.has(r.name) &&
      (config.workspaceType !== 'multiRepo' || r.name !== '.')
  )
  if (missing.length > 0) {
    config.repos.push(...missing)
    needsRewrite = true
  }

  if (config.repos.length === 0) {
    throw new Error(
      `${AWESOMEX_CONFIG_FILE} 中 repos 为空，gitspace "${gitspacePath}" 没有配置任何仓库。`
    )
  }

  if (needsRewrite) {
    await writeGitSpaceConfig(configPath, config)
  }

  return config
}

/** @deprecated use readOrCreateAwesomexConfig */
export async function readOrCreateGitSpaceConfig(
  gitspacePath: string,
  configPath: string
): Promise<GitSpaceConfig> {
  return readOrCreateAwesomexConfig(gitspacePath, configPath)
}
