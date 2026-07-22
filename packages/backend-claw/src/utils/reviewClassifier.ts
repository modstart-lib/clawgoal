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
 * Fast keyword-based classification for review decisions.
 * Returns the decision when a clear keyword is found, undefined otherwise.
 * Always prefer this before calling classifyReviewByLLM.
 */
export function classifyReviewByKeywords(
  text: string
): ReviewDecision | undefined {
  const normalized = text.trim()
  if (!normalized) return undefined

  // English word-boundary patterns (unambiguous — match at start of text only)
  if (/^(approve|merge|accepted)\b/i.test(normalized)) return 'approved'
  if (/^cancel\b/i.test(normalized)) return 'cancelled'
  if (/^reject\b/i.test(normalized)) return 'rejected'

  // Chinese patterns — if multiple categories match, defer to LLM
  // (e.g. "审核代码变更，选择合并、取消" contains both 合并 and 取消)
  if (
    /^(取消|终止|放弃|不合并)/.test(normalized) ||
    normalized.includes('取消合并') ||
    normalized.includes('终止当前')
  ) {
    return 'cancelled'
  }
  const hasApprove = normalized.includes('合并') || normalized.includes('通过')
  const hasCancel = normalized.includes('取消')
  const hasReject =
    normalized.includes('拒绝') ||
    normalized.includes('驳回') ||
    normalized.includes('继续修改') ||
    normalized.includes('继续调整') ||
    normalized.includes('修改') ||
    normalized.includes('追加') ||
    normalized.includes('添加')

  const matchCount = [hasApprove, hasCancel, hasReject].filter(Boolean).length
  if (matchCount === 1) {
    if (hasApprove) return 'approved'
    if (hasCancel) return 'cancelled'
    if (hasReject) return 'rejected'
  }
  return undefined
}

/**
 * Use LLM to classify review intent when keywords are insufficient.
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
 * Classify review intent: keywords first (fast, synchronous), LLM second (accurate fallback).
 * Use this when you already have the agent context and want a single call.
 */
export async function classifyReviewIntent(
  text: string,
  options: { tenantId: number; userId: number; agent: ReviewClassifierAgent }
): Promise<ReviewDecision | undefined> {
  const normalized = text.trim()
  if (!normalized) return undefined

  // 1. Fast keyword pre-check (no LLM call needed for common patterns)
  const keywordResult = classifyReviewByKeywords(normalized)
  if (keywordResult) return keywordResult

  // 2. LLM fallback for ambiguous cases
  return classifyReviewByLLM(normalized, options)
}
