import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { runFfmpeg, tempPath } from '../../../lib/media.js'
import { extname } from 'path'

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const inputPath = param.runInputs['File'] as string
    if (!inputPath) {
      return {
        status: 'error',
        statusMsg: '缺少输入 File (音频/视频文件路径)',
        runOutputs: {},
      }
    }
    const data = param.node.properties.data || {}
    const normalizationPercentage = Math.max(
      0,
      Math.min(100, Number(data.normalizationPercentage ?? 100))
    )
    const ext = extname(inputPath).replace('.', '').toLowerCase()
    const isVideo = ['mp4', 'avi', 'mov', 'mkv', 'webm'].includes(ext)
    const output = tempPath(isVideo ? 'mp4' : 'mp3')
    try {
      const volumeMultiplier = normalizationPercentage / 100
      const filterStr =
        normalizationPercentage === 0
          ? 'volume=0'
          : `loudnorm=I=-18:LRA=11:TP=-3,compand=attacks=0.3:decays=1:soft-knee=12:points=-80/-80|-60/-50|-30/-20|-10/-8|0/-2,highpass=f=80,lowpass=f=16000,alimiter=limit=0.8,volume=${volumeMultiplier}`
      let args: string[]
      if (isVideo) {
        args = [
          '-i',
          inputPath,
          '-filter_complex',
          `[0:a]${filterStr}[aout]`,
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-q:a',
          '0',
          '-map',
          '0:v:0',
          '-map',
          '[aout]',
          '-avoid_negative_ts',
          'make_zero',
          '-y',
          output,
        ]
      } else {
        args = [
          '-i',
          inputPath,
          '-af',
          filterStr,
          '-c:a',
          'libmp3lame',
          '-q:a',
          '0',
          '-y',
          output,
        ]
      }
      await runFfmpeg(args)
      return {
        status: 'success',
        statusMsg: '',
        runOutputs: { File: output },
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
