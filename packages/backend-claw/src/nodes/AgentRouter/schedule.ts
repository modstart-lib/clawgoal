import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
  WorkflowExecuteContext,
  WorkflowSchedule,
} from '../../../../backend/src/workflow/type.js'
import { getUserLang } from '../../../../backend/src/locale/index.js'
import { resolvePlaceholders } from '../../kernel/promptPlaceholders.js'
import type { WorkflowSharedContext } from '../types.js'
import { routeWorkflowBranch } from '../../kernel/platformRouter.js'
import { clawDb } from '../../storage/store/index.js'
import { classifyReviewIntent } from '../../utils/reviewClassifier.js'

async function getReviewDecisionRoute(
  branches: Array<{ name: string; description?: string }>,
  context: Record<string, unknown>,
  agent: {
    userId: number
    tenantId: number
    config: {
      models?: Record<string, unknown>
      model: { temperature?: number; maxTokens?: number }
    }
  },
  userMessage?: string
): Promise<string | undefined> {
  const names = new Set(branches.map((item) => item.name))
  if (
    !names.has('approved') ||
    !names.has('rejected') ||
    !names.has('cancelled')
  ) {
    return undefined
  }

  const reviewDecision = String(context.reviewDecision ?? '')
  if (
    reviewDecision === 'approved' ||
    reviewDecision === 'rejected' ||
    reviewDecision === 'cancelled'
  ) {
    return reviewDecision
  }

  // Check audit DB first (more reliable and cheaper than LLM)
  const auditId = Number(context.auditId ?? 0)
  if (auditId) {
    const audit = clawDb.findAgentAuditById(auditId)
    if (
      audit?.status === 'approved' ||
      audit?.status === 'rejected' ||
      audit?.status === 'cancelled'
    ) {
      return audit.status
    }
  } else {
    const sessionId = Number(context.sessionId ?? 0)
    const agentId = Number(context.agentId ?? 0)
    const tenantId = Number(context.tenantId ?? 0)
    const userId = Number(context.userId ?? 0)
    if (sessionId && agentId && tenantId && userId) {
      const latest = clawDb
        .listAgentAudits(tenantId, userId, {
          agentId,
          sessionId,
          limit: 1,
        })
        .find((item) =>
          ['approved', 'rejected', 'cancelled'].includes(item.status)
        )
      if (
        latest?.status === 'approved' ||
        latest?.status === 'rejected' ||
        latest?.status === 'cancelled'
      ) {
        return latest.status
      }
    }
  }

  // Infer decision from user message: keywords first, LLM fallback
  const messageDecision = await classifyReviewIntent(userMessage ?? '', {
    tenantId: agent.tenantId,
    userId: agent.userId,
    agent,
  })
  if (messageDecision) return messageDecision

  return undefined
}

/**
 * AgentRouter node — lightweight LLM call that returns a single routing key.
 *
 * The key is written to:
 *   - sharedContext.state.lastOutput
 *   - runData.Next (string anchor ID, consumed by engine conditional routing)
 *
 * node.properties.data fields:
 *   - modelSlot?: string        (default: 'router')
 *   - systemPromptExtra?: string
 *   - branches?: string[]       (valid branch names — for documentation only)
 */
export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam,
    _ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    const shared = param.sharedContext as WorkflowSharedContext
    const { agent, agentContext } = shared
    const state = shared.state

    const data = param.node.properties.data || {}
    const systemPromptExtra: string | undefined = data.systemPromptExtra
    const branches = Array.isArray(data.branches)
      ? (data.branches as Array<{ name?: unknown; description?: unknown }>)
          .map((item) => ({
            name: String(item.name ?? '')
              .trim()
              .toLowerCase(),
            description:
              typeof item.description === 'string'
                ? item.description
                : undefined,
          }))
          .filter((item) => item.name)
      : []

    const language = await getUserLang(
      Number(agent.tenantId),
      Number(agent.userId)
    )
    const resolvedSystemPrompt = await resolvePlaceholders(
      systemPromptExtra ?? '',
      {
        agentRoleName: agent.roleName,
        tenantId: agent.tenantId,
        userId: agent.userId,
        agentProjectId: agent.projectId,
        language,
        agentParam: agent.param,
        context: state.context,
      }
    )

    const log = agentContext.logger
    log.info(`[AgentRouter node=${param.node.id}] model:call`)

    if (branches.length === 0) {
      return {
        status: 'error',
        statusMsg: 'AgentRouter: branches is required',
        runOutputs: {},
      }
    }

    const latestHumanMessage = [...state.messages]
      .reverse()
      .find((msg) => msg._getType() === 'human')
    const userMessage =
      latestHumanMessage && typeof latestHumanMessage.content === 'string'
        ? latestHumanMessage.content
        : state.messages
            .map((msg) =>
              typeof msg.content === 'string'
                ? msg.content
                : JSON.stringify(msg.content ?? '')
            )
            .join('\n\n')
    const reviewRoute = await getReviewDecisionRoute(
      branches,
      {
        ...state.context,
        sessionId: agentContext.sessionId,
        agentId: agentContext.agentId,
        tenantId: agentContext.tenantId,
        userId: agentContext.userId,
      },
      agent,
      userMessage
    )
    if (reviewRoute) {
      log.info(
        `[AgentRouter node=${param.node.id}] routing key: "${reviewRoute}"`
      )
      return {
        status: 'success',
        statusMsg: '',
        runOutputs: { Route: reviewRoute },
        runData: { Next: reviewRoute, _meta: { router: 'review_decision' } },
      }
    }

    const routingKey = await routeWorkflowBranch({
      agent,
      bizId: String(agentContext.sessionId),
      userMessage,
      branches: resolvedSystemPrompt
        ? branches.map((item) => ({
            ...item,
            description: item.description
              ? `${item.description}\n${resolvedSystemPrompt}`
              : resolvedSystemPrompt,
          }))
        : branches,
    })
    log.info(`[AgentRouter node=${param.node.id}] routing key: "${routingKey}"`)

    // Router nodes do NOT write to state.lastOutput to avoid polluting the final reply

    return {
      status: 'success',
      statusMsg: '',
      runOutputs: { Route: routingKey },
      runData: { Next: routingKey, _meta: { router: 'platform' } },
    }
  },
} satisfies WorkflowSchedule
