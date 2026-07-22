import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { runFfmpeg, tempPath } from '../../../lib/media.js'
import { promises as fs } from 'fs'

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
    const outputVideo = tempPath('mp4')
    const outputSrt = tempPath('srt')
    try {
      // Mock: mute the original audio (replace with silence)
      await runFfmpeg([
        '-i',
        video,
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=44100:cl=stereo',
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-shortest',
        '-y',
        outputVideo,
      ])
      // Mock: generate a dummy SRT file
      await fs.writeFile(
        outputSrt,
        '1\n00:00:00,000 --> 00:00:02,000\n[声音替换处理完成]\n',
        'utf-8'
      )
      return {
        status: 'success',
        statusMsg: '',
        runOutputs: { Video: outputVideo, Srt: outputSrt },
      }
    } catch (e: any) {
      return {
        status: 'error',
        statusMsg: e.message || String(e),
        runOutputs: {},
      }
    }
  },
} satisfies FunctionCallSchedule
