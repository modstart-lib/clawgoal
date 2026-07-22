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
 * SubtitleTts — 通过 /api/mock/subtitleTts 接口将字幕转为音频
 * 输入: Srt (srt 文件路径或 srt 文本内容)
 * 输出: Audio (mp3 路径)
 */
export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const srt = param.runInputs['Srt'] as string | undefined
    if (!srt) {
      return {
        status: 'error',
        statusMsg: '缺少输入 Srt (字幕文件路径或内容)',
        runOutputs: {},
      }
    }
    let content: string
    if (/^\d+\s*\n/.test(srt.trim())) {
      content = srt
    } else {
      content = await fs.readFile(srt, 'utf-8')
    }
    const output = tempPath('mp3')
    try {
      const res = await fetch(
        `http://127.0.0.1:${config.port}/api/mock/subtitleTts`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ srt: content }),
        }
      )
      if (!res.ok) {
        const msg = await res.text()
        return {
          status: 'error',
          statusMsg: `mock/subtitleTts failed: ${msg}`,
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
