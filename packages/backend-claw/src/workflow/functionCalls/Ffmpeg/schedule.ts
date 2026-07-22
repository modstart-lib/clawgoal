import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { runFfmpeg, tempPath } from '../../../lib/media.js'

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const data = param.node.properties.data || {}
    const commands: string[] = Array.isArray(data.commands) ? data.commands : []
    if (commands.length === 0) {
      return {
        status: 'error',
        statusMsg: 'Missing config: commands',
        runOutputs: {},
      }
    }
    // 收集 File1-File5 输入
    const inputs: Record<string, string> = {}
    for (let i = 1; i <= 5; i++) {
      const v = param.runInputs[`File${i}`] as string | undefined
      if (v) inputs[`{input${i}}`] = v
    }
    // 预分配 Output1-Output5 临时路径
    const outputExt = String(data.outputExt || 'mp4')
    const outputs: Record<string, string> = {}
    for (let i = 1; i <= 5; i++) {
      outputs[`{output${i}}`] = tempPath(outputExt)
    }
    try {
      for (const cmd of commands) {
        const argsArr = cmd.trim().split(/\s+/).filter(Boolean)
        const resolved = argsArr.map((a) => inputs[a] ?? outputs[a] ?? a)
        if (!resolved.includes('-y')) resolved.push('-y')
        await runFfmpeg(resolved)
      }
      const runOutputs: Record<string, string> = {}
      for (let i = 1; i <= 5; i++) {
        runOutputs[`Output${i}`] = outputs[`{output${i}}`]
      }
      return { status: 'success', statusMsg: '', runOutputs }
    } catch (e: any) {
      return {
        status: 'error',
        statusMsg: e.message || String(e),
        runOutputs: {},
      }
    }
  },
} satisfies FunctionCallSchedule
