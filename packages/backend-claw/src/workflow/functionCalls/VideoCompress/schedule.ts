import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { runFfmpeg, tempPath } from '../../../lib/media.js'

export const VideoCompressSchedule: FunctionCallSchedule = {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const video = param.runInputs['Video'] as string
    if (!video) {
      return {
        status: 'error',
        statusMsg: '缺少输入 Video (视频文件路径)',
        runOutputs: {},
      }
    }
    const data = param.node.properties.data || {}
    const codec = String(data.codec || 'libx264')
    const resolution = String(data.resolution || '1280x720')
    const compressionLevel = Math.max(
      0,
      Math.min(100, Number(data.compressionLevel ?? 50))
    )
    const [width, height] = resolution.split('x').map(Number)
    const crf = Math.max(18, 51 - Math.floor(compressionLevel * 0.33))
    const output = tempPath('mp4')
    try {
      await runFfmpeg([
        '-i',
        video,
        '-vf',
        `scale=${width}:${height}`,
        '-c:v',
        codec,
        '-pix_fmt',
        'yuv420p',
        '-crf',
        String(crf),
        '-c:a',
        'aac',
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
}

export default VideoCompressSchedule satisfies FunctionCallSchedule
