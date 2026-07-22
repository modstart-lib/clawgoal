import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { runFfmpeg, tempPath, ffprobeVideoInfo } from '../../../lib/media.js'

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
    const zoomFactor = Math.max(1.0, Number(data.zoomFactor ?? 1.5))
    const cropX = Number(data.cropX ?? -1) // -1 = center
    const cropY = Number(data.cropY ?? -1) // -1 = center
    const output = tempPath('mp4')
    try {
      const info = await ffprobeVideoInfo(video)
      const scaledW = Math.round(info.width / zoomFactor)
      const scaledH = Math.round(info.height / zoomFactor)
      const cx = cropX < 0 ? Math.round((info.width - scaledW) / 2) : cropX
      const cy = cropY < 0 ? Math.round((info.height - scaledH) / 2) : cropY
      await runFfmpeg([
        '-i',
        video,
        '-vf',
        `crop=${scaledW}:${scaledH}:${cx}:${cy},scale=${info.width}:${info.height}`,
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
