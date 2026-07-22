/**
 * gitService.ts — Git fixed operations for agent workflows.
 *
 * All Git logic is centralized here, shared by role workflow nodes.
 * AI executors are prohibited from running git commands (enforced by pre/post snapshots).
 */
import path from 'node:path'
import type {
  GitSpaceConfig,
  ShellRunner,
} from '../../../../backend/src/utils/git.js'
import {
  generateFeatureName,
  createDevBranch,
  squashMergeBranch,
  forceCheckoutBranch,
  buildGitCommand,
  generateCommitMessage,
  DEFAULT_GIT_USER_NAME,
  DEFAULT_GIT_USER_EMAIL,
} from '../../../../backend/src/utils/git.js'
import { parseDiffStats } from '../../../../backend/src/utils/diff.js'
import {
  workspaceHostPrepare,
  type WorkspaceHostFileOps,
} from '../roles/util.js'

export interface GitSnapshot {
  branch: string
  head: string
  indexClean: boolean
}

function sanitizeRemoteBranchSegment(value: string): string {
  return (
    value
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'repo'
  )
}

function formatBranchTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

export function buildProgramerDevBranchName(input: {
  feature: string
  sessionId?: number
  branchPrefix?: string
  date?: Date
}): string {
  const feature = input.feature
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
  return `${input.branchPrefix ?? 'agent/programer'}/${formatBranchTimestamp(input.date)}_${String(input.sessionId ?? 0)}_${feature || 'changes'}`
}

/**
 * workspaceHostPrepare with retry for transient offline errors.
 */
export async function prepareWithRetry(
  gitspace: string,
  run: ShellRunner,
  fileOps: WorkspaceHostFileOps,
  maxRetries = 3,
  retryDelayMs = 5_000
): Promise<GitSpaceConfig> {
  let attempt = 0
  while (true) {
    attempt++
    try {
      return await workspaceHostPrepare(gitspace, run, fileOps)
    } catch (err: any) {
      const errStr = String(err)
      const isOffline =
        errStr.includes('offline') || errStr.includes('currently offline')
      if (attempt >= maxRetries || !isOffline) throw new Error(String(err))
      await new Promise((r) => setTimeout(r, retryDelayMs))
    }
  }
}

/**
 * Create dev branch for all repos from their main branches.
 */
export async function createDevBranches(
  gitspace: string,
  gsConfig: GitSpaceConfig,
  taskText: string,
  tenantId: number,
  userId: number,
  run: ShellRunner,
  sessionId?: number,
  branchPrefix = 'agent/programer'
): Promise<string> {
  const feature = await generateFeatureName(taskText, tenantId, userId)
  const devBranch = buildProgramerDevBranchName({
    feature,
    sessionId,
    branchPrefix,
  })

  for (const repo of gsConfig.repos) {
    await createDevBranch(
      path.join(gitspace, repo.name),
      devBranch,
      run,
      repo.mainBranch
    )
  }
  return devBranch
}

/**
 * Restore an existing dev branch from remote and check it out for all repos.
 */
export async function restoreDevBranches(
  gitspace: string,
  gsConfig: GitSpaceConfig,
  devBranch: string,
  run: ShellRunner,
  remoteBranches?: Record<string, string>
): Promise<void> {
  for (const repo of gsConfig.repos) {
    const repoPath = path.join(gitspace, repo.name)
    const remoteBranch = remoteBranches?.[repo.name] || devBranch
    await run(
      `git -C "${repoPath}" fetch origin "${remoteBranch}" 2>/dev/null || true`,
      repoPath
    )
    const remoteHead = (
      await run(
        `git -C "${repoPath}" rev-parse "origin/${remoteBranch}" 2>/dev/null || echo ''`,
        repoPath
      )
    ).trim()
    if (remoteHead) {
      await run(
        `git -C "${repoPath}" checkout -B "${devBranch}" "origin/${remoteBranch}"`,
        repoPath
      )
    } else {
      await run(`git -C "${repoPath}" checkout -f "${devBranch}"`, repoPath)
    }
  }
}

/**
 * Record Git pre-execution snapshot for each repo (branch, HEAD, index status).
 */
export async function recordPreSnapshot(
  gitspace: string,
  gsConfig: GitSpaceConfig,
  run: ShellRunner
): Promise<Record<string, GitSnapshot>> {
  const snapshots: Record<string, GitSnapshot> = {}
  for (const repo of gsConfig.repos) {
    const repoPath = path.join(gitspace, repo.name)
    const branch = (
      await run(
        `git -C "${repoPath}" rev-parse --abbrev-ref HEAD 2>/dev/null || echo ''`,
        repoPath
      )
    ).trim()
    const head = (
      await run(
        `git -C "${repoPath}" rev-parse HEAD 2>/dev/null || echo ''`,
        repoPath
      )
    ).trim()
    const indexStatus = (
      await run(
        `git -C "${repoPath}" diff --cached --quiet 2>/dev/null && echo clean || echo dirty`,
        repoPath
      )
    ).trim()
    snapshots[repo.name] = { branch, head, indexClean: indexStatus === 'clean' }
  }
  return snapshots
}

/**
 * Verify post-execution snapshot: branch and HEAD must not have changed.
 */
export async function verifyPostSnapshot(
  gitspace: string,
  gsConfig: GitSpaceConfig,
  preSnapshots: Record<string, GitSnapshot>,
  run: ShellRunner
): Promise<{ valid: boolean; errors: string[] }> {
  const errors: string[] = []
  for (const repo of gsConfig.repos) {
    const repoPath = path.join(gitspace, repo.name)
    const pre = preSnapshots[repo.name]
    if (!pre) continue
    const branch = (
      await run(
        `git -C "${repoPath}" rev-parse --abbrev-ref HEAD 2>/dev/null || echo ''`,
        repoPath
      )
    ).trim()
    const head = (
      await run(
        `git -C "${repoPath}" rev-parse HEAD 2>/dev/null || echo ''`,
        repoPath
      )
    ).trim()
    if (branch !== pre.branch) {
      errors.push(
        `[${repo.name}] branch changed: "${pre.branch}" → "${branch}"`
      )
    }
    if (head !== pre.head) {
      errors.push(
        `[${repo.name}] HEAD changed: "${pre.head.slice(0, 12)}" → "${head.slice(0, 12)}"`
      )
    }
  }
  return { valid: errors.length === 0, errors }
}

export async function resolveRemoteDevBranchMap(
  gitspace: string,
  gsConfig: GitSpaceConfig,
  devBranch: string,
  run: ShellRunner
): Promise<Record<string, string>> {
  const urls: Record<string, string> = {}
  const counts = new Map<string, number>()
  for (const repo of gsConfig.repos) {
    const repoPath = path.join(gitspace, repo.name)
    const url = (
      await run(
        `git -C "${repoPath}" config --get remote.origin.pushurl 2>/dev/null || git -C "${repoPath}" config --get remote.origin.url 2>/dev/null || echo ''`,
        repoPath
      )
    ).trim()
    urls[repo.name] = url || repo.name
    counts.set(urls[repo.name], (counts.get(urls[repo.name]) ?? 0) + 1)
  }
  return Object.fromEntries(
    gsConfig.repos.map((repo) => {
      const sharedRemote = (counts.get(urls[repo.name]) ?? 0) > 1
      const remoteBranch = sharedRemote
        ? `${devBranch}/${sanitizeRemoteBranchSegment(repo.name)}`
        : devBranch
      return [repo.name, remoteBranch]
    })
  )
}

/**
 * Commit AI changes and push dev branch to remote.
 * Returns headCommit per repo.
 */
export async function commitAndPushDevBranch(
  gitspace: string,
  gsConfig: GitSpaceConfig,
  devBranch: string,
  run: ShellRunner
): Promise<Record<string, string>> {
  const headCommits: Record<string, string> = {}
  const remoteBranches = await resolveRemoteDevBranchMap(
    gitspace,
    gsConfig,
    devBranch,
    run
  )
  for (const repo of gsConfig.repos) {
    const repoPath = path.join(gitspace, repo.name)
    const remoteBranch = remoteBranches[repo.name] || devBranch
    const currentBranch = (
      await run(
        `git -C "${repoPath}" rev-parse --abbrev-ref HEAD 2>/dev/null || echo ''`,
        repoPath
      )
    ).trim()
    if (currentBranch !== devBranch) {
      await run(
        `git -C "${repoPath}" checkout -f ${devBranch} 2>/dev/null || true`,
        repoPath
      )
    }
    const hasChanges = (
      await run(
        `git -C "${repoPath}" diff --cached --quiet 2>/dev/null && git -C "${repoPath}" diff --quiet 2>/dev/null && echo clean || echo dirty`,
        repoPath
      )
    ).trim()
    if (hasChanges === 'dirty') {
      await run(`git -C "${repoPath}" add -A`, repoPath)
      await run(
        buildGitCommand(
          `git -C "${repoPath}" commit -m "feat: coder changes"`,
          DEFAULT_GIT_USER_NAME,
          DEFAULT_GIT_USER_EMAIL
        ),
        repoPath
      )
    }
    const head = (
      await run(
        `git -C "${repoPath}" rev-parse HEAD 2>/dev/null || echo ''`,
        repoPath
      )
    ).trim()
    // 使用 force push 兼容多 repo 共享同一 remote 的场景
    const pushResult = await run(
      `git -C "${repoPath}" push --force origin HEAD:refs/heads/${remoteBranch} 2>&1`,
      repoPath
    )
    await run(
      `git -C "${repoPath}" fetch origin "${remoteBranch}" 2>/dev/null || true`,
      repoPath
    )
    const remoteHead = (
      await run(
        `git -C "${repoPath}" rev-parse "origin/${remoteBranch}" 2>/dev/null || echo ''`,
        repoPath
      )
    ).trim()
    if (!head || remoteHead !== head) {
      throw new Error(
        `[${repo.name}] devBranch push failed: remoteBranch=${remoteBranch}, remoteHead=${remoteHead || '(empty)'}, head=${head?.slice(0, 12) || '(empty)'}, push output: ${(pushResult || '').slice(0, 200)}`
      )
    }
    headCommits[repo.name] = remoteHead
  }
  return headCommits
}

/**
 * Collect review diffs using baseCommit..headCommit per repo.
 */
export async function collectReviewDiffs(
  gitspace: string,
  gsConfig: GitSpaceConfig,
  baseCommits: Record<string, string>,
  headCommits: Record<string, string>,
  run: ShellRunner
): Promise<{
  diffs: Record<string, string>
  diffStats: { additions: number; deletions: number }
}> {
  const diffs: Record<string, string> = {}
  let totalAdditions = 0
  let totalDeletions = 0
  for (const repo of gsConfig.repos) {
    const baseCommit = baseCommits[repo.name]
    const headCommit = headCommits[repo.name]
    if (!baseCommit || !headCommit) continue
    const repoPath = path.join(gitspace, repo.name)
    await run(
      `git -C "${repoPath}" fetch origin ${repo.mainBranch} ${headCommit} 2>/dev/null || true`,
      repoPath
    )
    const isAncestor = (
      await run(
        `git -C "${repoPath}" merge-base --is-ancestor ${baseCommit} ${headCommit} 2>/dev/null && echo yes || echo no`,
        repoPath
      )
    ).trim()
    if (isAncestor !== 'yes') {
      throw new Error(
        `[${repo.name}] baseCommit is not an ancestor of headCommit`
      )
    }
    const diff = await run(
      `git -C "${repoPath}" diff --binary --no-color ${baseCommit}..${headCommit} 2>/dev/null || echo ''`,
      repoPath
    )
    if (diff?.trim()) {
      diffs[repo.name] = diff
      const s = parseDiffStats(diff)
      totalAdditions += s.additions
      totalDeletions += s.deletions
    }
  }
  return {
    diffs,
    diffStats: { additions: totalAdditions, deletions: totalDeletions },
  }
}

/**
 * Merge devBranch into mainBranch for each repo with squash.
 */
export async function mergeRepos(
  gitspace: string,
  gsConfig: GitSpaceConfig,
  devBranch: string,
  summary: string,
  diffStat: string,
  diffs: Record<string, string | null>,
  run: ShellRunner,
  tenantId: number,
  userId: number
): Promise<{
  succeededRepos: string[]
  mergedCommits: Record<string, string>
  failedResults: { repo: string; error: string; isConflict: boolean }[]
}> {
  const succeededRepos: string[] = []
  const mergedCommits: Record<string, string> = {}
  const failedResults: { repo: string; error: string; isConflict: boolean }[] =
    []

  for (const repo of gsConfig.repos) {
    const repoPath = path.join(gitspace, repo.name)
    if (!diffs[repo.name]?.trim()) continue
    const commitMessage = await generateCommitMessage(
      [
        `Repository: ${repo.name}`,
        `Summary: ${summary}`,
        diffStat ? `Diff stat: ${diffStat}` : '',
        '',
        diffs[repo.name] ?? '',
      ]
        .filter(Boolean)
        .join('\n'),
      tenantId,
      userId
    )
    let lastResult: Awaited<ReturnType<typeof squashMergeBranch>> | undefined
    for (let attempt = 1; attempt <= 3; attempt++) {
      const res = await squashMergeBranch(
        repoPath,
        repo.mainBranch,
        devBranch,
        commitMessage,
        run,
        DEFAULT_GIT_USER_NAME,
        DEFAULT_GIT_USER_EMAIL
      )
      lastResult = res
      if (res.success && !res.output.includes('推送失败')) {
        succeededRepos.push(repo.name)
        mergedCommits[repo.name] = (
          await run(
            `git -C "${repoPath}" rev-parse ${repo.mainBranch} 2>/dev/null || echo ''`,
            repoPath
          )
        ).trim()
        break
      }
      if (!res.success || attempt >= 3) break
      await run(
        `git -C "${repoPath}" fetch origin ${repo.mainBranch} 2>/dev/null || true`,
        repoPath
      )
      await run(`git -C "${repoPath}" checkout -f ${repo.mainBranch}`, repoPath)
      await run(
        `git -C "${repoPath}" reset --hard origin/${repo.mainBranch} 2>/dev/null || true`,
        repoPath
      )
    }
    if (!succeededRepos.includes(repo.name)) {
      failedResults.push({
        repo: repo.name,
        error: lastResult?.output ?? 'merge failed',
        isConflict: lastResult?.isConflict ?? false,
      })
    }
  }
  return { succeededRepos, mergedCommits, failedResults }
}

/**
 * Checkout main branch for all repos (discard local changes, force).
 */
export async function checkoutMainBranches(
  gitspace: string,
  gsConfig: GitSpaceConfig,
  run: ShellRunner
): Promise<void> {
  for (const repo of gsConfig.repos) {
    await forceCheckoutBranch(
      path.join(gitspace, repo.name),
      repo.mainBranch,
      run
    ).catch(() => {})
  }
}

/**
 * For conflict resolution: merge main into dev branch to produce conflict markers.
 */
export async function mergeMainIntoDevBranch(
  gitspace: string,
  gsConfig: GitSpaceConfig,
  devBranch: string,
  run: ShellRunner
): Promise<void> {
  for (const repo of gsConfig.repos) {
    const repoPath = path.join(gitspace, repo.name)
    await forceCheckoutBranch(repoPath, repo.mainBranch, run).catch(() => {})
    await run(
      `git -C "${repoPath}" checkout -f ${devBranch} 2>&1 || true`,
      repoPath
    )
    await run(
      `git -C "${repoPath}" merge ${repo.mainBranch} 2>&1 || true`,
      repoPath
    )
  }
}
