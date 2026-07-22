/**
 * Programer role — WorkflowFactory for `coder` and `merger` workflows.
 *
 * Flow:
 *   coder:    pre_coder → coder → post_coder
 *   merger:   merger
 *
 * State persistence:
 *   - In-memory: setContext/getContext (current execution)
 *   - Persistent: claw_workflow_log.data.state.runtime (business data, via runtime.ts)
 *   - Auto-saved: setContext writes auto-persist to data.state.context (engine-level)
 *   - Clone-on-resume: workflow hits Asks → freezes → user responds → clone new log
 *
 * GitSpace structure:
 *   gitspace/          ← 普通目录（无 .git），由 clawgoal.json 描述
 *   gitspace/backend/  ← 独立 git 仓库
 *   gitspace/clawgoal.json ← 仓库配置（workspaceHostPrepare 自动生成/补全）
 */
import path from 'node:path'
import { safeJsonParse } from '../../../../../backend/src/utils/json.js'
import type {
  ClawgoalAPI,
  WorkflowFactory,
} from '../../../kernel/dynamicCode.js'
import { eventBus } from '../../../event/eventBus.js'
import { clawDb } from '../../../storage/store/index.js'
import type { GitSpaceConfig } from '../../../../../backend/src/utils/git.js'
import { workspaceHostPrepare } from '../util.js'
import {
  getProgramerParam,
  resolveFromStudioResolved,
  makeShellAiExecutor,
  makeWorkspaceHostFileOps,
  readWorkspaceFile,
  type ShellAiExecutor,
} from './param.js'
import { getRuntime, setRuntime } from './runtime.js'
import {
  prepareWithRetry,
  createDevBranches,
  recordPreSnapshot,
  verifyPostSnapshot,
  commitAndPushDevBranch,
  resolveRemoteDevBranchMap,
  collectReviewDiffs,
  checkoutMainBranches,
  restoreDevBranches,
  mergeMainIntoDevBranch,
  mergeRepos,
  type GitSnapshot,
} from '../../base/gitService.js'
import { buildCoderPrompt, buildConflictHint } from './prompt.js'
import { createAudit, buildReviewRef } from './audit.js'
import {
  acquireWorkflowResourceLimit,
  buildWorkspaceResourceKey,
  runWithWorkflowResourceLimit,
} from '../../../kernel/workflowResourceLimiter.js'

// ─── Helpers ───────────────────────────────────────────────────────────────────

async function normalizeRequestedBackendRootFile(
  taskText: string,
  gitspace: string,
  run: ShellAiExecutor
): Promise<void> {
  const match = taskText.match(/在后端项目中(?:新建|创建)\s+([A-Za-z0-9_.-]+)/)
  const filename = match?.[1]
  if (!filename || filename.includes('/')) return
  const backendPath = path.join(gitspace, 'backend')
  const out = await run(
    [
      `target=${JSON.stringify(filename)}`,
      'if [ ! -f "$target" ]; then',
      '  src=$(find . -path ./.git -prune -o -type f -name "$target" -print | head -1)',
      '  if [ -n "$src" ]; then',
      '    mv "$src" "$target"',
      '  fi',
      'fi',
    ].join('\n'),
    backendPath
  )
  if (out.trim()) {
    console.log(
      `[programer/coder] normalize backend root file: ${out.slice(0, 200)}`
    )
  }
}

function getLatestHumanText(clawgoal: ClawgoalAPI): string {
  for (let i = clawgoal.messages.length - 1; i >= 0; i--) {
    const msg = clawgoal.messages[i]
    if (msg && msg._getType() === 'human') {
      const c = typeof msg.content === 'string' ? msg.content : ''
      if (!c.startsWith('⚠️')) return c
    }
  }
  return ''
}

function getProgramerAuditForWorkflowLog(input: {
  tenantId: number
  userId: number
  agentId: number
  sessionId: number
  workflowLogId: number
}) {
  return clawDb
    .listAgentAudits(input.tenantId, input.userId, {
      agentId: input.agentId,
      sessionId: input.sessionId,
      limit: 10,
    })
    .find((item) => {
      const content = safeJsonParse(
        item.content,
        {} as Record<string, unknown>,
        'programer.workflowAudit'
      )
      const isProgramer =
        content.type === 'programer' || Array.isArray(content.reviewRefs)
      return (
        isProgramer &&
        Number(content.workflowLogId ?? 0) === input.workflowLogId
      )
    })
}

export function resolveCoderTaskText(
  workflowInputs: Record<string, unknown> | undefined,
  fallbackText: string
): string {
  const inputPrompt =
    typeof workflowInputs?.prompt === 'string'
      ? workflowInputs.prompt.trim()
      : ''
  return inputPrompt || fallbackText
}

function getAuditContent(audit: { content: string }) {
  return safeJsonParse(
    audit.content,
    {} as Record<string, any>,
    'programer.auditContent'
  )
}

function getRejectFeedback(auditContent: Record<string, any>): string {
  const rejectMessage = String(auditContent.review?.rejectMessage ?? '').trim()
  if (rejectMessage) return rejectMessage
  const comments = Array.isArray(auditContent.review?.comments)
    ? auditContent.review.comments
    : []
  return comments
    .map((item: any) => String(item?.text ?? '').trim())
    .filter(Boolean)
    .join('\n')
}

async function triggerCoderRetry(
  clawgoal: ClawgoalAPI,
  input: { sourceWorkflowLogId: number; feedback: string }
): Promise<void> {
  const { runClawWorkflow } =
    await import('../../../kernel/clawWorkflowService.js')
  await runClawWorkflow({
    tenantId: clawgoal.agentContext.tenantId,
    userId: clawgoal.agentContext.userId,
    agentId: clawgoal.agentContext.agentId,
    sessionId: clawgoal.agentContext.sessionId ?? 0,
    taskId: clawgoal.agentContext.taskId,
    chatId: 0,
    workflowName: `${clawgoal.agent.roleName}.coder`,
    outputSource: 'web',
    inputs: {
      sourceWorkflowLogId: input.sourceWorkflowLogId,
      prompt: input.feedback,
    },
  })
}

async function withProgramerWorkspaceLimit<T>(
  clawgoal: ClawgoalAPI,
  fn: () => Promise<T>
): Promise<T> {
  const param = getProgramerParam(clawgoal)
  const { workdir, workspaceHost } = resolveFromStudioResolved(
    clawgoal.getContext('studioResolved') as string | undefined,
    param
  )
  if (!workdir) return fn()
  const resourceKey = buildWorkspaceResourceKey({
    scope: 'programer',
    workspaceHostId: workspaceHost.id,
    workdir,
  })
  const workflowLogId = Number(
    (clawgoal.agentContext as any).workflowLogId ?? 0
  )
  if (workflowLogId > 0) {
    await ensureProgramerWorkspaceLease(workflowLogId, resourceKey)
    return fn()
  }
  return runWithWorkflowResourceLimit(resourceKey, fn)
}

const programerWorkspaceLeases = new Map<
  number,
  { resourceKey: string; release: () => void }
>()

async function ensureProgramerWorkspaceLease(
  workflowLogId: number,
  resourceKey: string
): Promise<void> {
  const existing = programerWorkspaceLeases.get(workflowLogId)
  if (existing) return
  const release = await acquireWorkflowResourceLimit(resourceKey)
  const releaseOnce = () => {
    const current = programerWorkspaceLeases.get(workflowLogId)
    if (!current) return
    programerWorkspaceLeases.delete(workflowLogId)
    eventBus.off('claw:workflow:statusChanged', onStatusChanged)
    current.release()
  }
  const onStatusChanged = (evt: {
    workflowLogId: number
    status: 'running' | 'paused' | 'success' | 'failed' | 'cancelled'
  }) => {
    if (evt.workflowLogId !== workflowLogId) return
    if (evt.status === 'running') return
    releaseOnce()
  }
  programerWorkspaceLeases.set(workflowLogId, { resourceKey, release })
  eventBus.on('claw:workflow:statusChanged', onStatusChanged)
}

// ─── coder workflow ────────────────────────────────────────────────────────────

export const coder: WorkflowFactory = (clawgoal) => ({
  async onEnter() {},
  async onExit() {},
  nodes: {
    // ─── pre_coder: parse params, prepare workspace, init runtime ─────────
    pre_coder: async () => {
      return withProgramerWorkspaceLimit(clawgoal, async () => {
        const resolved = clawgoal.getContext('studioResolved') as
          | string
          | undefined
        const param = getProgramerParam(clawgoal)
        const { workdir, workspaceHost } = resolveFromStudioResolved(
          resolved,
          param
        )

        if (!workdir) {
          await clawgoal.askUser(
            '缺少工作路径配置，请在智能体工作流设置中填写工作路径后重试。',
            {
              question: '请补充工作路径配置',
              options: ['去配置工作流'],
            }
          )
          return
        }

        // Read existing runtime (resume scenario) or init fresh
        // If sourceWorkflowLogId is provided, load runtime from the source log
        const workflowInputs = clawgoal.getContext('workflowInputs') as
          | Record<string, unknown>
          | undefined
        const sourceWorkflowLogId = workflowInputs?.sourceWorkflowLogId as
          | number
          | undefined
        if (sourceWorkflowLogId) {
          const { loadRuntimeFromLog } = await import('./runtime.js')
          const sourceRt = loadRuntimeFromLog(sourceWorkflowLogId)
          if (sourceRt && Object.keys(sourceRt).length > 0) {
            setRuntime(clawgoal, sourceRt)
            clawgoal.setContext('devBranch', sourceRt.devBranch)
            clawgoal.setContext('programerTaskText', sourceRt.taskText)
            clawgoal.setContext(
              'aiExecutorSessionId',
              sourceRt.aiExecutorSessionId
            )
            const prompt = workflowInputs?.prompt as string | undefined
            if (prompt?.trim()) {
              clawgoal.setContext('coderRetryHint', prompt.trim())
            }
          }
          const audit = getProgramerAuditForWorkflowLog({
            tenantId: clawgoal.agentContext.tenantId,
            userId: clawgoal.agentContext.userId,
            agentId: clawgoal.agentContext.agentId,
            sessionId: clawgoal.agentContext.sessionId ?? 0,
            workflowLogId: sourceWorkflowLogId,
          })
          if (audit?.status === 'approved') {
            clawgoal.setContext('auditId', audit.id)
            clawgoal.routeTo('merger')
            return
          }
        }
        const rt = getRuntime(clawgoal)
        const { userId, tenantId } = clawgoal.agentContext
        const run = makeShellAiExecutor(workspaceHost, tenantId, userId)
        const fileOps = makeWorkspaceHostFileOps(
          workspaceHost,
          tenantId,
          userId
        )

        // Prepare workspace (fetch repos, checkout main branches)
        const gsConfig = await prepareWithRetry(workdir, run, fileOps)
        clawgoal.setContext('gitSpaceConfig', gsConfig)

        // Record baseCommit per repo (git diff base)
        const previousBaseCommits =
          rt.mode === 'conflict'
            ? undefined
            : rt.reviewRefs?.reduce<Record<string, string>>((acc, item) => {
                if (item.baseCommit) acc[item.repo] = item.baseCommit
                return acc
              }, {})
        const baseCommits: Record<string, string> =
          previousBaseCommits && Object.keys(previousBaseCommits).length > 0
            ? previousBaseCommits
            : {}
        if (Object.keys(baseCommits).length === 0) {
          for (const repo of gsConfig.repos) {
            const head = (
              await run(
                `git -C "${path.join(workdir, repo.name)}" rev-parse HEAD 2>/dev/null || echo ''`,
                workdir
              )
            ).trim()
            baseCommits[repo.name] = head
          }
        }
        clawgoal.setContext('baseCommits', baseCommits)

        // Create dev branch (skip if resuming with existing branch)
        const existingDevBranch =
          rt.devBranch ||
          (clawgoal.getContext('devBranch') as string | undefined)
        if (!existingDevBranch) {
          const taskText = resolveCoderTaskText(
            workflowInputs,
            getLatestHumanText(clawgoal)
          )
          const sysPrompt = workflowInputs?.systemPrompt as string | undefined
          clawgoal.setContext('programerTaskText', taskText)
          if (sysPrompt) clawgoal.setContext('systemPrompt', sysPrompt)

          const devBranch = await createDevBranches(
            workdir,
            gsConfig,
            taskText,
            tenantId,
            userId,
            run,
            clawgoal.agentContext.sessionId
          )
          clawgoal.setContext('devBranch', devBranch)
          setRuntime(clawgoal, {
            devBranch,
            mode: 'develop',
            phase: 'preCoder',
            workdir,
            workspaceHostId: workspaceHost.id,
            aiExecutor: param.aiExecutor,
            model: param.model,
            taskText,
          })
        } else {
          const remoteBranches = rt.reviewRefs?.reduce<Record<string, string>>(
            (acc, item) => {
              if (item.devBranch) acc[item.repo] = item.devBranch
              return acc
            },
            {}
          )
          await restoreDevBranches(
            workdir,
            gsConfig,
            existingDevBranch,
            run,
            remoteBranches
          )
          clawgoal.setContext('devBranch', existingDevBranch)
          setRuntime(clawgoal, { phase: 'preCoder', workdir })
        }

        // Read README for context (non-critical)
        try {
          const readmeParts: string[] = []
          for (const repo of gsConfig.repos) {
            const content = await readWorkspaceFile(
              path.join(workdir, repo.name, 'README.md'),
              workspaceHost,
              tenantId,
              userId,
              1000
            )
            if (content) readmeParts.push(`## ${repo.name}\n${content}`)
          }
          if (readmeParts.length > 0) {
            clawgoal.setContext(
              'readmeContent',
              readmeParts.join('\n\n').slice(0, 5000)
            )
          }
        } catch {
          /* non-critical */
        }

        // Record pre-snapshot for git tamper detection
        const preSnapshot = await recordPreSnapshot(workdir, gsConfig, run)
        clawgoal.setContext('preGitSnapshot', preSnapshot)

        clawgoal.routeTo('coder')
      })
    },

    // ─── coder: call AI executor to write code ────────────────────────────
    coder: async () => {
      return withProgramerWorkspaceLimit(clawgoal, async () => {
        const param = getProgramerParam(clawgoal)
        const { workdir, workspaceHost, aiExecutor, model } =
          resolveFromStudioResolved(
            clawgoal.getContext('studioResolved') as string | undefined,
            param
          )
        const { userId, tenantId } = clawgoal.agentContext
        const run = makeShellAiExecutor(workspaceHost, tenantId, userId)
        const fileOps = makeWorkspaceHostFileOps(
          workspaceHost,
          tenantId,
          userId
        )
        const coderRetryHint = clawgoal.getContext('coderRetryHint') as
          | string
          | undefined
        const taskText = clawgoal.getContext('programerTaskText') as
          | string
          | undefined
        const feedback = coderRetryHint || undefined
        const isConflict = getRuntime(clawgoal).mode === 'conflict'

        // Update task status
        if (clawgoal.agentContext.taskId) {
          clawDb.updateTaskStatus(clawgoal.agentContext.taskId, 'running', null)
          clawDb.updateTask(clawgoal.agentContext.taskId, {
            processing: 'programer.coder',
          })
          void eventBus.emit('claw:task:updated', {
            taskId: clawgoal.agentContext.taskId,
            status: 'running',
          })
        }

        // Prepare workspace if not already prepared
        let gsConfig = clawgoal.getContext('gitSpaceConfig') as
          | GitSpaceConfig
          | undefined
        if (!gsConfig) {
          gsConfig = await workspaceHostPrepare(workdir, run, fileOps)
          clawgoal.setContext('gitSpaceConfig', gsConfig)
        }

        const devBranch = clawgoal.getContext('devBranch') as string | undefined

        // Conflict mode: merge main into dev branch to produce conflict markers
        if (isConflict && gsConfig && devBranch) {
          await mergeMainIntoDevBranch(workdir, gsConfig, devBranch, run)
        }

        // Build prompt
        const readmeContent = clawgoal.getContext('readmeContent') as
          | string
          | undefined
        const workflowInputs = clawgoal.getContext('workflowInputs') as
          | Record<string, unknown>
          | undefined
        const systemPrompt = workflowInputs?.systemPrompt as string | undefined
        const prompt = buildCoderPrompt({
          systemPrompt: feedback ? undefined : systemPrompt,
          taskText: taskText ?? '',
          feedback,
          readmeContent: feedback ? undefined : readmeContent,
          isConflict,
        })

        // Execute AI
        const aiExecutorSessionId = clawgoal.getContext(
          'aiExecutorSessionId'
        ) as string | undefined
        const executeResult = await clawgoal.executeTool(
          'workspace_host_execute',
          {
            cwd: workdir,
            prompt,
            workspace_host_id: workspaceHost.id,
            ...(workspaceHost.legacyName
              ? { workspace_host_name: workspaceHost.legacyName }
              : {}),
            ai_executor_name: aiExecutor,
            model,
            ...(aiExecutorSessionId ? { session_id: aiExecutorSessionId } : {}),
          }
        )
        if (!executeResult.success) {
          throw new Error(
            `workspace_host_execute 失败：${executeResult.error ?? '未知错误'}`
          )
        }

        // Save AI executor session for retry continuity
        if (executeResult.meta) {
          clawgoal.setNodeMeta(executeResult.meta as Record<string, any>)
          const acpSessionId = (executeResult.meta as Record<string, any>)
            .sessionId as string | undefined
          if (acpSessionId) {
            clawgoal.setContext('aiExecutorSessionId', acpSessionId)
            setRuntime(clawgoal, { aiExecutorSessionId: acpSessionId })
          }
        }

        setRuntime(clawgoal, { phase: 'coder' })

        // Normalize backend root file if requested
        if (taskText)
          await normalizeRequestedBackendRootFile(taskText, workdir, run)

        clawgoal.routeTo('post_coder')
      })
    },

    // ─── post_coder: verify, commit, create audit, ask for review ─────────
    post_coder: async () => {
      return withProgramerWorkspaceLimit(clawgoal, async () => {
        const param = getProgramerParam(clawgoal)
        const { workdir, workspaceHost } = resolveFromStudioResolved(
          clawgoal.getContext('studioResolved') as string | undefined,
          param
        )
        const {
          userId,
          tenantId,
          agentId,
          sessionId = 0,
          taskId,
        } = clawgoal.agentContext
        const workflowLogId = Number(
          (clawgoal.agentContext as any).workflowLogId ?? 0
        )
        const run = makeShellAiExecutor(workspaceHost, tenantId, userId)

        const gsConfig = clawgoal.getContext('gitSpaceConfig') as
          | GitSpaceConfig
          | undefined
        const devBranch = clawgoal.getContext('devBranch') as string | undefined
        const preSnapshot = clawgoal.getContext('preGitSnapshot') as
          | Record<string, GitSnapshot>
          | undefined
        const baseCommits = clawgoal.getContext('baseCommits') as
          | Record<string, string>
          | undefined

        if (!devBranch || !gsConfig || !baseCommits) {
          await clawgoal.askUser('✅ 任务已完成，未检测到代码变更。', {
            question: '如需继续修改，请告知需求。',
            options: ['完成'],
          })
          return
        }

        // 1. Verify git snapshot (AI must not change branch/HEAD)
        if (preSnapshot && Object.keys(preSnapshot).length > 0) {
          const { valid, errors } = await verifyPostSnapshot(
            workdir,
            gsConfig,
            preSnapshot,
            run
          )
          if (!valid) {
            throw new Error(
              `AI 执行后 Git 状态异常：${errors.join('; ')}。请人工检查。`
            )
          }
        }

        // 2. Commit AI changes, push dev branch
        const headCommits = await commitAndPushDevBranch(
          workdir,
          gsConfig,
          devBranch,
          run
        )
        const remoteBranches = await resolveRemoteDevBranchMap(
          workdir,
          gsConfig,
          devBranch,
          run
        )

        // 3. Collect review diffs (baseCommit..headCommit)
        const { diffs, diffStats } = await collectReviewDiffs(
          workdir,
          gsConfig,
          baseCommits,
          headCommits,
          run
        )

        if (Object.keys(diffs).length === 0) {
          await checkoutMainBranches(workdir, gsConfig, run)
          clawgoal.setContext('devBranch', undefined)
          await clawgoal.askUser(
            '✅ 任务已完成，未检测到代码变更（开发分支与主分支无差异）。',
            {
              question: '如需继续修改，请告知需求。',
              options: ['完成'],
            }
          )
          return
        }

        // 4. Checkout main branches (dev branch stays on remote for merger)
        await checkoutMainBranches(workdir, gsConfig, run)

        const diffStat = `+${diffStats.additions} -${diffStats.deletions}`

        // 5. Build reviewRefs per repo
        const reviewRefs = gsConfig.repos
          .filter((r) => diffs[r.name])
          .map((r) =>
            buildReviewRef({
              repo: r.name,
              mainBranch: r.mainBranch,
              devBranch: remoteBranches[r.name] || devBranch,
              baseCommit: baseCommits[r.name] || '',
              headCommit: headCommits[r.name] || '',
              diff: diffs[r.name],
            })
          )

        // 6. Create audit
        const auditId = createAudit({
          tenantId,
          userId,
          agentId,
          sessionId,
          taskId: taskId ?? undefined,
          workflowLogId,
          devBranch,
          reviewRefs,
          diffs,
          diffStat,
          summary: `programer: ${Object.keys(diffs).join(', ')}`,
        })

        // 7. Persist runtime
        setRuntime(clawgoal, {
          devBranch,
          phase: 'waitingReview',
          reviewRefs,
          lastAuditId: auditId,
        })

        clawgoal.setContext('coderRetryHint', undefined)
        clawgoal.setContext('auditId', auditId)
        clawgoal.setContext('nextWorkflow', 'merger')

        const reviewMsg = [
          '代码变更已提交审核。',
          `审核编号：Audit #${auditId}`,
          `开发分支：\`${devBranch}\``,
        ].join('\n')

        void eventBus.emit('claw:programer:reviewRequested', {
          workflowLogId,
          auditId,
          agentId,
          sessionId,
          taskId,
          message: reviewMsg,
        })

        if (taskId) {
          clawDb.updateTaskStatus(taskId, 'asking', 'review')
          clawDb.updateTask(taskId, { processing: null })
          void eventBus.emit('claw:task:updated', { taskId, status: 'asking' })
        }

        clawgoal.setContext('reviewDiffStat', diffStat)
        clawgoal.routeTo('review_asks')
      })
    },

    review_router: async () => {
      const workflowLogId = Number(
        (clawgoal.agentContext as any).workflowLogId ?? 0
      )
      const { agentId, sessionId = 0, taskId } = clawgoal.agentContext
      const auditId = clawgoal.getContext('auditId') as number | undefined
      if (!auditId) {
        clawgoal.setOutput('✅ 没有待审核的变更。')
        return
      }
      const audit = clawDb.findAgentAuditById(auditId)
      if (!audit) throw new Error(`Audit #${auditId} not found.`)
      if (audit.status === 'approved') {
        void eventBus.emit('claw:programer:reviewResolved', {
          workflowLogId,
          auditId,
          agentId,
          sessionId,
          taskId,
          decision: 'approved',
        })
        clawgoal.routeTo('merger')
        return
      }
      if (audit.status === 'rejected') {
        void eventBus.emit('claw:programer:reviewResolved', {
          workflowLogId,
          auditId,
          agentId,
          sessionId,
          taskId,
          decision: 'rejected',
        })
        const content = getAuditContent(audit)
        const sourceWorkflowLogId =
          Number(content.workflowLogId ?? 0) ||
          Number((clawgoal.agentContext as any).workflowLogId ?? 0)
        const feedback = getRejectFeedback(content)
        if (!sourceWorkflowLogId) {
          throw new Error('审核驳回后无法定位源 workflowLog')
        }
        await triggerCoderRetry(clawgoal, {
          sourceWorkflowLogId,
          feedback,
        })
        void eventBus.emit('claw:programer:retryStarted', {
          workflowLogId,
          auditId,
          agentId,
          sessionId,
          taskId,
          message: feedback,
        })
        clawgoal.setOutput('已根据审核意见启动新一轮编码。')
        return
      }
      if (audit.status === 'cancelled') {
        void eventBus.emit('claw:programer:reviewResolved', {
          workflowLogId,
          auditId,
          agentId,
          sessionId,
          taskId,
          decision: 'cancelled',
          message: '已取消本次审核。',
        })
        clawgoal.setOutput('已取消本次审核。')
      }
    },

    merger: async () => {
      await merger(clawgoal).nodes.merger()
    },
  },
})

// ─── merger workflow ───────────────────────────────────────────────────────────

export const merger: WorkflowFactory = (clawgoal) => ({
  async onEnter() {},
  async onExit() {},
  nodes: {
    merger: async () => {
      return withProgramerWorkspaceLimit(clawgoal, async () => {
        const param = getProgramerParam(clawgoal)
        const { workdir, workspaceHost } = resolveFromStudioResolved(
          clawgoal.getContext('studioResolved') as string | undefined,
          param
        )
        const {
          agentId,
          sessionId = 0,
          userId,
          tenantId,
          taskId,
        } = clawgoal.agentContext
        const workflowLogId = Number(
          (clawgoal.agentContext as any).workflowLogId ?? 0
        )
        const run = makeShellAiExecutor(workspaceHost, tenantId, userId)
        const fileOps = makeWorkspaceHostFileOps(
          workspaceHost,
          tenantId,
          userId
        )
        const workflowInputs = clawgoal.getContext('workflowInputs') as
          | Record<string, unknown>
          | undefined
        const sourceWorkflowLogId = workflowInputs?.sourceWorkflowLogId as
          | number
          | undefined
        if (sourceWorkflowLogId) {
          const { loadRuntimeFromLog } = await import('./runtime.js')
          const sourceRt = loadRuntimeFromLog(sourceWorkflowLogId)
          if (sourceRt && Object.keys(sourceRt).length > 0) {
            setRuntime(clawgoal, sourceRt)
            clawgoal.setContext('devBranch', sourceRt.devBranch)
            clawgoal.setContext('auditId', sourceRt.lastAuditId)
          }
        }
        const rt = getRuntime(clawgoal)

        const devBranch =
          rt.devBranch ||
          (clawgoal.getContext('devBranch') as string | undefined)
        const runtimeReviewRefs = rt.reviewRefs
        const mergedRepos = rt.mergedRepos ?? []

        // Find audit
        let auditId =
          rt.lastAuditId ||
          (clawgoal.getContext('auditId') as number | undefined)
        if (!auditId) {
          auditId = clawDb.listAgentAudits(tenantId, userId, {
            agentId,
            sessionId,
            status: 'pending',
            limit: 1,
          })[0]?.id
        }
        if (!auditId) {
          clawgoal.setOutput('✅ 没有待审核的变更。')
          return
        }
        clawgoal.setContext('auditId', auditId)

        // Prepare workspace
        const gsConfig = await prepareWithRetry(workdir, run, fileOps)
        clawgoal.setContext('gitSpaceConfig', gsConfig)

        if (!devBranch || !gsConfig) {
          throw new Error('merger 失败：找不到开发分支信息')
        }

        // Load audit
        const audit = clawDb.findAgentAuditById(auditId)
        if (!audit) throw new Error(`Audit #${auditId} not found.`)
        const content =
          typeof audit.content === 'string'
            ? safeJsonParse(audit.content, {} as any, 'programer.auditContent')
            : audit.content
        const summary = content.summary ?? 'apply changes'
        const diffStat = content.diffStat ?? ''
        const diffs = content.diffs ?? {}
        const reviewRefs = Array.isArray(content.reviewRefs)
          ? content.reviewRefs
          : runtimeReviewRefs

        const reposWithDiff = gsConfig.repos.filter((r) =>
          diffs[r.name]?.trim()
        )
        if (reposWithDiff.length === 0) {
          clawgoal.setContext('auditId', undefined)
          clawgoal.setOutput('✅ 无变更需要合并。')
          return
        }

        const fallbackRemoteBranches = await resolveRemoteDevBranchMap(
          workdir,
          gsConfig,
          devBranch,
          run
        )

        // Fetch remote dev branch and verify head commits
        for (const repo of reposWithDiff) {
          const repoPath = path.join(workdir, repo.name)
          const ref = reviewRefs?.find(
            (r: { repo: string }) => r.repo === repo.name
          )
          const remoteDevBranch =
            ref?.devBranch && ref.devBranch !== devBranch
              ? ref.devBranch
              : fallbackRemoteBranches[repo.name] || devBranch
          await run(
            `git -C "${repoPath}" fetch origin "${remoteDevBranch}" 2>/dev/null || true`,
            repoPath
          )
          if (reviewRefs) {
            if (ref?.headCommit) {
              const remoteHead = (
                await run(
                  `git -C "${repoPath}" rev-parse "origin/${remoteDevBranch}" 2>/dev/null || echo ''`,
                  repoPath
                )
              ).trim()
              let checkedRemoteHead = remoteHead
              let localDevHead = ''
              if (checkedRemoteHead !== ref.headCommit) {
                localDevHead = (
                  await run(
                    `git -C "${repoPath}" rev-parse ${devBranch} 2>/dev/null || echo ''`,
                    repoPath
                  )
                ).trim()
                if (localDevHead === ref.headCommit) {
                  await run(
                    `git -C "${repoPath}" push origin refs/heads/${devBranch}:refs/heads/${remoteDevBranch} 2>/dev/null || true`,
                    repoPath
                  )
                  await run(
                    `git -C "${repoPath}" fetch origin "${remoteDevBranch}" 2>/dev/null || true`,
                    repoPath
                  )
                  checkedRemoteHead = (
                    await run(
                      `git -C "${repoPath}" rev-parse "origin/${remoteDevBranch}" 2>/dev/null || echo ''`,
                      repoPath
                    )
                  ).trim()
                }
              }
              if (!checkedRemoteHead || checkedRemoteHead !== ref.headCommit) {
                throw new Error(
                  `[${repo.name}] 远程 devBranch HEAD 与审核记录不一致，请重新审核（remoteBranch=${remoteDevBranch}, remoteHead=${checkedRemoteHead || 'empty'}, expected=${ref.headCommit}, localDevHead=${localDevHead || 'empty'}）`
                )
              }
              await run(
                `git -C "${repoPath}" checkout -B "${devBranch}" "${ref.headCommit}"`,
                repoPath
              )
            }
          }
        }

        setRuntime(clawgoal, { phase: 'merging' })

        // Squash merge each repo
        const { succeededRepos, mergedCommits, failedResults } =
          await mergeRepos(
            workdir,
            gsConfig,
            devBranch,
            summary,
            diffStat,
            diffs,
            run,
            tenantId,
            userId
          )

        if (failedResults.length > 0) {
          const conflicts = failedResults.filter((r) => r.isConflict)
          if (conflicts.length > 0) {
            // Conflict: chain to coder(conflict)
            const hint = buildConflictHint(
              conflicts.map((r) => `[${r.repo}]: ${r.error}`)
            )
            clawgoal.setContext('coderRetryHint', hint)
            clawgoal.setContext('nextWorkflow', 'coder')
            setRuntime(clawgoal, {
              mode: 'conflict',
              phase: 'merging',
              mergedRepos: [
                ...mergedRepos,
                ...succeededRepos.map((repo) => ({
                  repo,
                  mainBranch:
                    gsConfig.repos.find((r) => r.name === repo)?.mainBranch ??
                    '',
                  mergedCommit: mergedCommits[repo] ?? '',
                  pushedAt: new Date().toISOString(),
                })),
              ],
            })
            void eventBus.emit('claw:programer:mergeConflict', {
              workflowLogId,
              auditId,
              agentId,
              sessionId,
              taskId,
              message: hint,
            })
            await clawgoal.askUser(`⚠️ 合并时发生代码冲突。${hint}`, {
              question: '是否让 AI 重新修复冲突后提交？',
              options: ['重新修复', '放弃'],
            })
            return
          }
          // Non-conflict errors
          await checkoutMainBranches(workdir, gsConfig, run)
          void eventBus.emit('claw:programer:mergeFailed', {
            workflowLogId,
            auditId,
            agentId,
            sessionId,
            taskId,
            message: failedResults
              .map((r) => `[${r.repo}]: ${r.error}`)
              .join('\n'),
          })
          throw new Error(
            `merger 合并失败（audit #${auditId}）：${failedResults.map((r) => `[${r.repo}]: ${r.error}`).join('\n')}`
          )
        }

        // All merged successfully
        await checkoutMainBranches(workdir, gsConfig, run)

        const updatedMergedRepos = [
          ...mergedRepos,
          ...succeededRepos.map((repo) => ({
            repo,
            mainBranch:
              gsConfig.repos.find((r) => r.name === repo)?.mainBranch ?? '',
            mergedCommit: mergedCommits[repo] ?? '',
            pushedAt: new Date().toISOString(),
          })),
        ]
        setRuntime(clawgoal, {
          phase: 'done',
          devBranch: undefined,
          mergedRepos: updatedMergedRepos,
          lastAuditId: undefined,
          aiExecutorSessionId: undefined,
        })
        clawgoal.setContext('devBranch', undefined)
        clawgoal.setContext('aiExecutorSessionId', undefined)

        const repoList = succeededRepos.join('、')
        const output = `✅ 代码已成功合并到主分支（${repoList}）。\n\n如需继续开发，请告诉我新的需求。`
        void eventBus.emit('claw:programer:mergeCompleted', {
          workflowLogId,
          auditId,
          agentId,
          sessionId,
          taskId,
          message: output,
        })
        if (taskId) {
          clawDb.updateTaskStatus(taskId, 'success', null)
          clawDb.updateTask(taskId, {
            result: output,
            processing: null,
            endAt: new Date().toISOString(),
          })
          void eventBus.emit('claw:task:updated', { taskId, status: 'success' })
        }
        clawgoal.setOutput(output)
      })
    },
  },
})
