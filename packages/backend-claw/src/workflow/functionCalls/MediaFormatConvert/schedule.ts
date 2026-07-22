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
    const inputPath = param.runInputs['Value'] as string
    if (!inputPath) {
      return {
        status: 'error',
        statusMsg: '缺少输入 Value (媒体文件路径)',
        runOutputs: {},
      }
    }
    const data = param.node.properties.data || {}
    const targetFormat = String(data.targetFormat || 'mp4')
    const videoCodec = String(data.videoCodec || 'libx264')
    // Auto-select audio codec based on target format when not explicitly provided
    const audioCodecMap: Record<string, string> = {
      mp3: 'libmp3lame',
      ogg: 'libvorbis',
      wav: 'pcm_s16le',
      flac: 'flac',
      opus: 'libopus',
    }
    const audioCodec = String(
      data.audioCodec || audioCodecMap[targetFormat] || 'aac'
    )
    const videoBitrate = Number(data.videoBitrate || 0)
    const audioBitrate = Number(data.audioBitrate || 0)
    const lossless = Boolean(data.lossless)
    const ext = extname(inputPath).replace('.', '').toLowerCase()
    const isVideo = ['mp4', 'avi', 'mov', 'mkv', 'webm'].includes(ext)
    const output = tempPath(targetFormat)
    try {
      const args: string[] = ['-i', inputPath]
      if (isVideo) {
        if (lossless) {
          args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '0')
        } else {
          args.push('-c:v', videoCodec)
          if (videoBitrate > 0) args.push('-b:v', `${videoBitrate}k`)
        }
      }
      if (lossless) {
        args.push('-c:a', 'aac', '-q:a', '0')
      } else {
        args.push('-c:a', audioCodec)
        if (audioBitrate > 0) args.push('-b:a', `${audioBitrate}k`)
      }
      args.push('-y', output)
      await runFfmpeg(args)
      return {
        status: 'success',
        statusMsg: '',
        runOutputs: { Value: output },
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
