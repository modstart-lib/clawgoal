import {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
  WorkflowExecuteContext,
  WorkflowNode,
  WorkflowSchedule,
} from '../../../../../backend/src/workflow/type.js'
import { resolveVariables } from '../../../../../backend/src/workflow/variable.js'
import { wtl } from '../../../../../backend/src/workflow/i18n.js'

const CHAT_OUTPUTS_KEY = '__chatOutputs'
type ChatOutputType = 'text' | 'image' | 'file'

interface ChatOutputItem {
  type: ChatOutputType
  value: string
}

function normalizeText(value: unknown): string {
  return String(value ?? '').trim()
}

function normalizeType(value: unknown): ChatOutputType {
  return value === 'image' || value === 'file' ? value : 'text'
}

function normalizeOutputs(
  data: Record<string, any> | undefined
): ChatOutputItem[] {
  if (Array.isArray(data?.outputs)) {
    return data.outputs
      .map((item: any) => ({
        type: normalizeType(item?.type),
        value: normalizeText(item?.value),
      }))
      .filter((item) => item.value)
  }
  return []
}

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam,
    _ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    const outputs = normalizeOutputs(param.node.properties.data)
      .map((item) => ({
        type: item.type,
        value: resolveVariables(item.value, param.variables, ''),
      }))
      .filter((item) => item.value)
    if (outputs.length === 0) {
      return {
        status: 'error',
        statusMsg: '对话输出不能为空',
        runOutputs: {},
      }
    }
    const text = outputs
      .filter((item) => item.type === 'text')
      .map((item) => item.value)
      .join('\n')
    const images = outputs
      .filter((item) => item.type === 'image')
      .map((item) => item.value)
    const files = outputs
      .filter((item) => item.type === 'file')
      .map((item) => item.value)
    if (!Array.isArray(param.sharedContext[CHAT_OUTPUTS_KEY])) {
      param.sharedContext[CHAT_OUTPUTS_KEY] = []
    }
    param.sharedContext[CHAT_OUTPUTS_KEY].push({
      text: text || undefined,
      images: images.length > 0 ? images : undefined,
      files: files.length > 0 ? files : undefined,
    })
    return {
      status: 'success',
      statusMsg: '',
      runOutputs: { Text: text, Images: images, Files: files },
    }
  },
  async check(node: WorkflowNode, lang?: 'zh-CN' | 'en-US') {
    const outputs = normalizeOutputs(node.properties.data)
    if (outputs.length === 0)
      throw new Error(wtl(lang, 'wfInputFieldRequired' as any, 'Output'))
  },
} satisfies WorkflowSchedule
