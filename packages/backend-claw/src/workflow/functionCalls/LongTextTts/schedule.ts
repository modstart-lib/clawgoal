import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { tempPath } from '../../../lib/media.js'
import { config } from '../../../../../backend/src/config/index.js'
import { promises as fs } from 'fs'

/**
 * LongTextTts — 通过 /api/mock/tts 接口将文字转为音频
 * 输入: Text (string)
 * 输出: Audio (mp3 路径)
 */
export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const text = param.runInputs['Text'] as string | undefined
    if (!text) {
      return {
        status: 'error',
        statusMsg: 'Missing input: Text',
        runOutputs: {},
      }
    }
    const output = tempPath('mp3')
    try {
      const res = await fetch(`http://127.0.0.1:${config.port}/api/mock/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      })
      if (!res.ok) {
        const msg = await res.text()
        return {
          status: 'error',
          statusMsg: `mock/tts failed: ${msg}`,
          runOutputs: {},
        }
      }
      const buf = Buffer.from(await res.arrayBuffer())
      await fs.writeFile(output, buf)
      return { status: 'success', statusMsg: '', runOutputs: { Audio: output } }
    } catch (e: any) {
      return {
        status: 'error',
        statusMsg: e.message || String(e),
        runOutputs: {},
      }
    }
  },
} satisfies FunctionCallSchedule
