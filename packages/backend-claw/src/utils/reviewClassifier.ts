import {
  modelCall,
  resolveAgentModelListByRef,
} from '../../../backend/src/model/model/index.js'

export type ReviewDecision = 'approved' | 'cancelled' | 'rejected'

export interface ReviewClassifierAgent {
  userId: number
  tenantId: number
  config: {
    models?: Record<string, unknown>
    model: { temperature?: number; maxTokens?: number }
  }
}

/**
 * Exact command classification for review decisions.
 */
export function classifyReviewByExactCommand(
  text: string
): ReviewDecision | undefined {
  const normalized = text.trim()
  if (!normalized) return undefined

  const command = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)[0]
  if (command === 'approved') return 'approved'
  if (command === 'cancelled') return 'cancelled'
  if (command === 'rejected') return 'rejected'

  const lower = normalized.toLowerCase()
  if (lower === 'approved' || lower === 'approve') return 'approved'
  if (lower === 'cancelled' || lower === 'cancel') return 'cancelled'
  if (lower === 'rejected' || lower === 'reject') return 'rejected'
  if (normalized === '审核合并') return 'approved'
  if (normalized === '取消合并') return 'cancelled'
  if (normalized === '继续修改') return 'rejected'
  return undefined
}

/**
 * Use LLM to classify review intent when exact commands are insufficient.
 * Only call this when you have a pending audit and need accurate understanding.
 */
export async function classifyReviewByLLM(
  text: string,
  options: { tenantId: number; userId: number; agent: ReviewClassifierAgent }
): Promise<ReviewDecision | undefined> {
  const normalized = text.trim()
  if (!normalized) return undefined

  try {
    const { modelConfigs } = await resolveAgentModelListByRef(
      options.agent,
      'router'
    )
    if (!modelConfigs || modelConfigs.length === 0) return undefined

    const result = await modelCall({
      tenantId: options.tenantId,
      userId: options.userId,
      biz: 'AgentRouter',
      bizId: 'review-decision',
      modelConfigList: modelConfigs,
      systemPrompt:
        'You are a review decision classifier. Determine what the user intends to do with the review.\n' +
        'Respond with exactly one word from: approved, cancelled, rejected.\n' +
        '- approved: user agrees, approves, accepts, or wants to merge\n' +
        '- cancelled: user wants to cancel, abort, or drop\n' +
        '- rejected: user disagrees, rejects, declines, or wants changes/modifications to the code',
      userPrompt: normalized,
      temperature: 0,
      maxRetry: 1,
    })

    if (result.type === 'text') {
      const decision = result.content.trim().toLowerCase()
      if (['approved', 'cancelled', 'rejected'].includes(decision)) {
        return decision as ReviewDecision
      }
    }
  } catch {
    // fallback to caller
  }

  return undefined
}

/**
 * Classify review intent: exact commands first, LLM second (accurate fallback).
 * Use this when you already have the agent context and want a single call.
 */
export async function classifyReviewIntent(
  text: string,
  options: { tenantId: number; userId: number; agent: ReviewClassifierAgent }
): Promise<ReviewDecision | undefined> {
  const normalized = text.trim()
  if (!normalized) return undefined

  // 1. Exact command pre-check
  const exactResult = classifyReviewByExactCommand(normalized)
  if (exactResult) return exactResult

  // 2. LLM fallback for ambiguous cases
  return classifyReviewByLLM(normalized, options)
}
