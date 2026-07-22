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
    if (!video) {
      return {
        status: 'error',
        statusMsg: '缺少输入 Video (视频文件路径)',
        runOutputs: {},
      }
    }
    const data = param.node.properties.data || {}
    const targetWidth = Number(data.targetWidth || 1280)
    const targetHeight = Number(data.targetHeight || 720)
    const fillMode = String(data.fillMode || 'black') as
      | 'blur'
      | 'black'
      | 'crop'
      | 'stretch'
    const output = tempPath('mp4')
    try {
      const args: string[] = ['-i', video]
      if (fillMode === 'crop') {
        args.push(
          '-vf',
          `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=increase,crop=${targetWidth}:${targetHeight},setsar=1`
        )
      } else if (fillMode === 'blur') {
        const blurFilter = [
          `[0:v]scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=increase,crop=${targetWidth}:${targetHeight},gblur=sigma=20[bg]`,
          `[0:v]scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease[fg]`,
          `[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1`,
        ].join(';')
        args.push('-filter_complex', blurFilter)
      } else if (fillMode === 'black') {
        args.push(
          '-vf',
          `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease,pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`
        )
      } else {
        args.push('-vf', `scale=${targetWidth}:${targetHeight},setsar=1`)
      }
      args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18')
      args.push(
        '-c:a',
        'aac',
        '-s',
        `${targetWidth}x${targetHeight}`,
        '-y',
        output
      )
      await runFfmpeg(args)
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
