import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
  WorkflowExecuteContext,
  WorkflowNode,
  WorkflowSchedule,
} from '../../type.js'
import { wt, wtl } from '../../i18n.js'

const MAX_DELAY_MS = 60_000

function normalizeDelayMs(value: unknown): number {
  const ms = Number(value ?? 1000)
  if (!Number.isFinite(ms) || ms < 0 || ms > MAX_DELAY_MS) {
    throw new Error(`Delay ms must be between 0 and ${MAX_DELAY_MS}`)
  }
  return ms
}

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam,
    ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    let ms: number
    try {
      ms = normalizeDelayMs(param.node.properties.data?.ms)
    } catch {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'wfDelayMsInvalid', MAX_DELAY_MS),
        runOutputs: {},
      }
    }
    await new Promise<void>((resolve) => setTimeout(resolve, ms))
    return {
      status: 'success',
      statusMsg: wt(ctx, 'WfExecuteSuccess'),
      runOutputs: {},
      runData: { waited: ms },
    }
  },
  async check(node: WorkflowNode, lang?: 'zh-CN' | 'en-US') {
    try {
      normalizeDelayMs(node.properties.data?.ms)
    } catch {
      throw new Error(wtl(lang, 'wfDelayMsInvalid', MAX_DELAY_MS))
    }
  },
} satisfies WorkflowSchedule
