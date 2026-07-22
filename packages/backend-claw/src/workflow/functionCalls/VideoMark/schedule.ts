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
    const video = param.runInputs['Video'] as string
    if (!video)
      return {
        status: 'error',
        statusMsg: '缺少输入 Video (视频文件路径)',
        runOutputs: {},
      }
    const data = param.node.properties.data || {}
    const borderWidth = Number(data.borderWidth ?? 4)
    const borderColor = String(data.borderColor || '#FF0000').replace('#', '')
    const borderOpacity = Math.max(
      0,
      Math.min(1, Number(data.borderOpacity ?? 1))
    )
    const output = tempPath('mp4')
    try {
      const bw = Math.max(1, borderWidth)
      // Use pad filter to add a solid color border around the video
      const padFilter = `pad=width=iw+${bw * 2}:height=ih+${bw * 2}:x=${bw}:y=${bw}:color=0x${borderColor}@${borderOpacity.toFixed(2)}`
      await runFfmpeg([
        '-i',
        video,
        '-vf',
        padFilter,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '18',
        '-c:a',
        'copy',
        '-y',
        output,
      ])
      return { status: 'success', statusMsg: '', runOutputs: { Video: output } }
    } catch (e: any) {
      return {
        status: 'error',
        statusMsg: e.message || String(e),
        runOutputs: {},
      }
    }
  },
} satisfies FunctionCallSchedule
