import {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
  WorkflowExecuteContext,
  WorkflowNode,
  WorkflowSchedule,
} from '../../type.js'
import { resolveVariables } from '../../variable.js'
import { wt, wtl } from '../../i18n.js'

function normalizeVariables(
  value: unknown
): Array<{ name: string; value: any }> {
  if (!Array.isArray(value)) return []
  return value.map((item) => ({
    name: String(item?.name ?? '').trim(),
    value: item?.value,
  }))
}

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam,
    ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    const variables = normalizeVariables(param.node.properties.data?.variables)
    if (!variables || variables.length === 0) {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'WfVariableNotConfigured'),
        runOutputs: {},
      }
    }
    const resultVariables: Record<string, any> = {}
    for (const variable of variables) {
      if (!variable.name) {
        return {
          status: 'error',
          statusMsg: wt(ctx, 'wfVariableNameRequired'),
          runOutputs: {},
        }
      }
      resultVariables[variable.name] = resolveVariables(
        variable.value,
        param.variables,
        ''
      )
    }
    return {
      status: 'success',
      statusMsg: '',
      runOutputs: {},
      runData: { variables: resultVariables },
    }
  },
  async check(node: WorkflowNode, lang?: 'zh-CN' | 'en-US') {
    const variables = normalizeVariables(node.properties.data?.variables)
    if (variables.length === 0)
      throw new Error(wtl(lang, 'wfVariableNotConfigured'))
    for (const variable of variables) {
      if (!variable.name) throw new Error(wtl(lang, 'wfVariableNameRequired'))
      if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(variable.name)) {
        throw new Error(wtl(lang, 'wfVariableNameInvalid', variable.name))
      }
    }
  },
} satisfies WorkflowSchedule
