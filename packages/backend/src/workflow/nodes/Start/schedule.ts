import {
  NodeRunParam,
  NodeRunResult,
  NodeRunController,
  TriggerConfig,
  TriggerMode,
  WorkflowExecuteContext,
  WorkflowNode,
  WorkflowSchedule,
} from '../../type.js'
import { wtl } from '../../i18n.js'

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam,
    _ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    return {
      status: 'success',
      statusMsg: '',
      runOutputs: JSON.parse(JSON.stringify(param.runInputs)),
    }
  },
  async check(node: WorkflowNode, lang?: 'zh-CN' | 'en-US') {
    const triggerConfig: TriggerConfig | undefined =
      node.properties.data?.triggerConfig
    if (!triggerConfig) return // default manual mode, always valid

    const validModes: TriggerMode[] = ['manual', 'scheduled', 'event']
    if (!validModes.includes(triggerConfig.mode)) {
      throw new Error(wtl(lang, 'wfTriggerModeInvalid', triggerConfig.mode))
    }

    if (triggerConfig.mode === 'scheduled') {
      if (!triggerConfig.cronExpression?.trim()) {
        throw new Error(wtl(lang, 'wfCronRequired'))
      }
      const parts = triggerConfig.cronExpression.trim().split(/\s+/)
      if (parts.length !== 5) {
        throw new Error(wtl(lang, 'wfCronInvalidParts'))
      }
    }

    if (triggerConfig.mode === 'event') {
      const eventName = triggerConfig.eventName?.trim()
      if (!eventName) {
        throw new Error(wtl(lang, 'wfEventTypeRequired'))
      }
    }
  },
} satisfies WorkflowSchedule
