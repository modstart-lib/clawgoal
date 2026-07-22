/**
 * audit.ts — Construct claw_agent_audit content with reviewRefs.
 */
import { clawDb } from '../../../storage/store/index.js'
import type { AgentAuditDiffContent } from '../../../storage/store/agentAudit.js'
import type { ReviewRef } from './runtime.js'

/**
 * Create an audit record with the full diff and reviewRefs.
 * Returns the audit ID.
 */
export function createAudit(input: {
  tenantId: number
  userId: number
  agentId: number
  sessionId: number
  taskId?: number
  workflowLogId: number
  devBranch: string
  reviewRefs: ReviewRef[]
  diffs: Record<string, string>
  diffStat: string
  summary: string
}): number {
  const content: AgentAuditDiffContent = {
    type: 'programer',
    workflowLogId: input.workflowLogId,
    devBranch: input.devBranch,
    reviewRefs: input.reviewRefs,
    diffs: { ...input.diffs },
    diffStat: input.diffStat,
    summary: input.summary,
  }

  const auditRow = clawDb.insertAgentAudit({
    tenantId: input.tenantId,
    userId: input.userId,
    agentId: input.agentId,
    taskId: input.taskId ?? undefined,
    sessionId: input.sessionId,
    content,
  })
  return auditRow.id
}

export function buildReviewRef(input: {
  repo: string
  mainBranch: string
  devBranch: string
  baseCommit: string
  headCommit: string
  diff: string
  conflictBaseCommit?: string
}): ReviewRef {
  return {
    repo: input.repo,
    mainBranch: input.mainBranch,
    devBranch: input.devBranch,
    baseCommit: input.baseCommit,
    headCommit: input.headCommit,
    lastReviewDiff: input.diff,
    ...(input.conflictBaseCommit
      ? { conflictBaseCommit: input.conflictBaseCommit }
      : {}),
  }
}
