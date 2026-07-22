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
    const prompt = param.runInputs['Prompt'] || ''
    if (!prompt) {
      result.statusMsg = wt(ctx, 'WfPromptRequired')
      return result
    }
    const nameRef: string = param.node.properties.data?.model || ''
    const resolvedRef =
      !nameRef || nameRef === 'default' || !nameRef.includes('|')
        ? 'default'
        : nameRef
    const modelConfigList = await getModelConfigList(
      ctx.userId,
      ctx.tenantId,
      resolvedRef
    )
    if (!modelConfigList || modelConfigList.length === 0) {
      result.statusMsg = wt(ctx, 'WfModelNotConfigured')
      return result
    }
    const format: string = param.node.properties.data?.format || 'text'
    const systemPrompt: string = param.node.properties.data?.systemPrompt || ''
    const temperature = Number(param.node.properties.data?.temperature)
    const maxTokens = Number(param.node.properties.data?.maxTokens)
    try {
      const ret = await modelCall({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        biz: 'flow_llm',
        bizId: param.node.id,
        systemPrompt,
        userPrompt: prompt,
        modelConfigList,
        temperature: Number.isFinite(temperature) ? temperature : undefined,
        maxTokens:
          Number.isInteger(maxTokens) && maxTokens > 0 ? maxTokens : undefined,
      })
      if (!ret) {
        result.statusMsg = wt(ctx, 'WfModelCallFailed')
        return result
      }
      let content = ''
      if (ret.type === 'text') {
        content = ret.content
      } else if (ret.type === 'json') {
        content = JSON.stringify(ret.data)
      }
      result.runOutputs['Text'] = content
      result.runOutputs['Json'] = {}
      if (format === 'json' && content) {
        let c = content.trim()
        if (/^```json/.test(c))
          c = c
            .replace(/^```json/, '')
            .replace(/```$/, '')
            .trim()
        else if (/^```/.test(c))
          c = c.replace(/^```/, '').replace(/```$/, '').trim()
        try {
          result.runOutputs['Json'] = JSON.parse(c)
        } catch {
          result.statusMsg = wt(ctx, 'WfParseResponseFailed') + ': ' + c
          return result
        }
      }
      result.status = 'success'
      result.statusMsg = wt(ctx, 'WfExecuteSuccess')
    } catch (err) {
      result.statusMsg = wt(ctx, 'WfModelCallError') + ': ' + String(err)
    }
    return result
  },
  async check(node: WorkflowNode, lang?: 'zh-CN' | 'en-US') {
    const { model, temperature, maxTokens } = node.properties.data || {}
    if (!model) throw new Error(wtl(lang, 'WfModelNotConfiguredCheck'))
    if (
      temperature !== undefined &&
      (!Number.isFinite(Number(temperature)) ||
        Number(temperature) < 0 ||
        Number(temperature) > 2)
    ) {
      throw new Error(wtl(lang, 'wfTemperatureInvalid'))
    }
    if (
      maxTokens !== undefined &&
      (!Number.isInteger(Number(maxTokens)) || Number(maxTokens) <= 0)
    ) {
      throw new Error(wtl(lang, 'wfMaxTokensInvalid'))
    }
  },
} satisfies WorkflowSchedule
