import {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
  WorkflowExecuteContext,
  WorkflowNode,
  WorkflowSchedule,
} from '../../type.js'
import { modelCall } from '../../../model/model/index.js'
import { getModelConfigList } from '../../../utils/setting.js'
import { wt, wtl } from '../../i18n.js'

interface SmartRouterBranch {
  id: string
  name: string
  description: string
}

function normalizeBranches(value: unknown): SmartRouterBranch[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => ({
      id: String(item?.id ?? '').trim(),
      name: String(item?.name ?? '').trim(),
      description: String(item?.description ?? '').trim(),
    }))
    .filter((item) => item.id && item.name)
}

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam,
    ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    const result: NodeRunResult = {
      status: 'error',
      statusMsg: wt(ctx, 'WfUnknownError'),
      runOutputs: {},
      runData: {},
    }

    const data = param.node.properties.data || {}
    const branches: SmartRouterBranch[] = normalizeBranches(data.branches)
    const nameRef: string = data.model || ''
    const resolvedRef =
      !nameRef || nameRef === 'default' || !nameRef.includes('|')
        ? 'default'
        : nameRef

    if (branches.length === 0) {
      result.statusMsg = wt(ctx, 'WfBranchNotConfigured')
      return result
    }

    const rawInput = param.runInputs['Input'] ?? ''
    const input = String(rawInput)

    if (!input) {
      result.statusMsg = wt(ctx, 'WfInputEmpty')
      return result
    }

    if (data.routeTo) {
      const routeTo = String(data.routeTo)
      const matched = branches.find(
        (b) => b.id === routeTo || b.name === routeTo
      )
      result.runData!['Next'] = matched ? matched.id : 'default'
      result.runOutputs['Branch'] = matched ? matched.name : 'default'
      result.status = 'success'
      result.statusMsg = `${wt(ctx, 'WfSmartRouterRoutedTo')}: ${matched ? matched.name : wt(ctx, 'WfSmartRouterDefault')}`
      return result
    }

    const branchLines = branches
      .map((b, i) => `${i + 1}. ${b.name}: ${b.description}`)
      .join('\n')

    const systemPrompt = `${wt(ctx, 'WfSmartRouterPrompt')}\n${branchLines}`

    const modelConfigList = await getModelConfigList(
      ctx.userId,
      ctx.tenantId,
      resolvedRef
    )
    if (!modelConfigList || modelConfigList.length === 0) {
      result.statusMsg = wt(ctx, 'WfSmartRouterModelNotConfigured')
      return result
    }

    try {
      const ret = await modelCall({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        biz: 'flow_smart_router',
        bizId: param.node.id,
        systemPrompt,
        userPrompt: String(input),
        modelConfigList,
      })

      if (!ret) {
        result.statusMsg = wt(ctx, 'WfSmartRouterCallFailed')
        return result
      }

      const content = ret.type === 'text' ? ret.content.trim() : ''
      const normalizedContent = content.toLowerCase()
      const matched = branches.find((b) => {
        const name = b.name.toLowerCase()
        return normalizedContent === name || normalizedContent.includes(name)
      })

      result.runData!['Next'] = matched ? matched.id : 'default'
      result.runOutputs['Branch'] = matched ? matched.name : 'default'
      result.status = 'success'
      result.statusMsg = `${wt(ctx, 'WfSmartRouterRoutedTo')}: ${matched ? matched.name : wt(ctx, 'WfSmartRouterDefault')}`
    } catch (err) {
      result.statusMsg = wt(ctx, 'WfSmartRouterCallError') + ': ' + String(err)
    }

    return result
  },

  async check(node: WorkflowNode, lang?: 'zh-CN' | 'en-US') {
    const data = node.properties.data || {}
    if (!data.model) throw new Error(wtl(lang, 'WfModelNotConfiguredCheck'))
    const branches = normalizeBranches(data.branches)
    if (branches.length === 0)
      throw new Error(wtl(lang, 'WfBranchNotConfiguredCheck'))
    const ids = new Set<string>()
    for (const branch of branches) {
      if (ids.has(branch.id)) {
        throw new Error(wtl(lang, 'wfBranchIdDuplicated', branch.id))
      }
      ids.add(branch.id)
    }
  },
} satisfies WorkflowSchedule
