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
    const background = param.runInputs['Image'] as string | undefined
    const bgColor = String(data.bgColor || '#000000')
    const outputWidth = Number(data.outputWidth || 1920)
    const outputHeight = Number(data.outputHeight || 1080)
    const videoX = Number(data.videoX ?? 0)
    const videoY = Number(data.videoY ?? 0)
    const videoWidth = Number(data.videoWidth || outputWidth)
    const videoHeight = Number(data.videoHeight || outputHeight)
    const output = tempPath('mp4')
    try {
      if (background) {
        // Image background: scale bg to output size, overlay video
        const filterComplex = [
          `[0:v]scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=increase,crop=${outputWidth}:${outputHeight}[bg]`,
          `[1:v]scale=${videoWidth}:${videoHeight}[fg]`,
          `[bg][fg]overlay=${videoX}:${videoY}`,
        ].join(';')
        await runFfmpeg([
          '-i',
          background,
          '-i',
          video,
          '-filter_complex',
          filterComplex,
          '-map',
          '1:a:0',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '18',
          '-c:a',
          'aac',
          '-shortest',
          '-y',
          output,
        ])
      } else {
        // Solid color background
        const colorHex = bgColor.replace('#', '')
        const videoInfo = await ffprobeVideoInfo(video)
        await runFfmpeg([
          '-f',
          'lavfi',
          '-i',
          `color=c=0x${colorHex}:s=${outputWidth}x${outputHeight}:r=${videoInfo.fps.toFixed(3)}`,
          '-i',
          video,
          '-filter_complex',
          `[1:v]scale=${videoWidth}:${videoHeight}[fg];[0:v][fg]overlay=${videoX}:${videoY}[out]`,
          '-map',
          '[out]',
          '-map',
          '1:a:0',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '18',
          '-c:a',
          'aac',
          '-shortest',
          '-y',
          output,
        ])
      }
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
