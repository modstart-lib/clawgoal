import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
  WorkflowExecuteContext,
  WorkflowNode,
  WorkflowSchedule,
} from '../../../../../backend/src/workflow/type.js'
import { wt, wtl } from '../../../../../backend/src/workflow/i18n.js'

function normalizeOptions(
  value: unknown
): Array<{ id: string; label: string }> {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => ({
      id: String(item?.id ?? '').trim(),
      label: String(item?.label ?? '').trim(),
    }))
    .filter((item) => item.id && item.label)
}

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam,
    ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    const options = normalizeOptions(param.node.properties.data?.options)
    const selected: string | undefined =
      param.node.properties.data?.selectedChoice
    if (options.length === 0) {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'wfAsksOptionsRequired' as any),
        runOutputs: {},
      }
    }

    if (selected) {
      const opt = options.find((o) => o.id === selected)
      return {
        status: 'success',
        statusMsg: `${wt(ctx, 'wfAsksSelected' as any)}: ${opt?.label ?? selected}`,
        runOutputs: { choice: opt?.label ?? selected },
        runData: { selectedChoice: selected, Next: selected, options },
      }
    }

    return {
      status: 'pause',
      statusMsg: wt(ctx, 'wfAsksWaiting' as any),
      runOutputs: {},
      runData: {
        options,
        actionView: buildActionViewFromContext(param.sharedContext),
      },
    }
  },
  async check(node: WorkflowNode, lang?: 'zh-CN' | 'en-US') {
    if (normalizeOptions(node.properties.data?.options).length === 0) {
      throw new Error(wtl(lang, 'wfAsksOptionsRequired' as any))
    }
  },
} satisfies WorkflowSchedule

function buildActionViewFromContext(sharedContext: Record<string, any>) {
  const auditId = Number(sharedContext?.state?.context?.auditId ?? 0)
  if (!auditId) return undefined
  return {
    label: '查看代码变更',
    data: {
      auditId,
      diffStat: String(sharedContext?.state?.context?.reviewDiffStat ?? ''),
    },
  }
}
