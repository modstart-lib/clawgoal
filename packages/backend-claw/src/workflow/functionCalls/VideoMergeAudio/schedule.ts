import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import {
  ffprobeGetMediaDuration,
  runFfmpeg,
  tempPath,
} from '../../../lib/media.js'

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const video = param.runInputs['Video'] as string
    const audio = param.runInputs['Audio'] as string
    if (!video)
      return {
        status: 'error',
        statusMsg: '缺少输入 Video (视频文件路径)',
        runOutputs: {},
      }
    if (!audio)
      return {
        status: 'error',
        statusMsg: '缺少输入 Audio (音频文件路径)',
        runOutputs: {},
      }
    const data = param.node.properties.data || {}
    const volume = Number(data.volume ?? 100)
    const loopAudio = Boolean(data.loopAudio)
    const fadeInTime = Number(data.fadeInTime || 0)
    const fadeOutTime = Number(data.fadeOutTime || 0)
    const output = tempPath('mp4')
    try {
      const args: string[] = []
      args.push('-i', video)
      if (loopAudio) args.push('-stream_loop', '-1')
      args.push('-i', audio)
      const audioFilters: string[] = []
      if (volume !== 100) audioFilters.push(`volume=${volume / 100}`)
      if (fadeInTime > 0)
        audioFilters.push(`afade=t=in:ss=0:d=${fadeInTime / 1000}`)
      if (fadeOutTime > 0) {
        const videoDuration = await ffprobeGetMediaDuration(video)
        const fadeOutStart = Math.max(0, videoDuration - fadeOutTime / 1000)
        audioFilters.push(
          `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOutTime / 1000}`
        )
      }
      const audioProcessed =
        audioFilters.length > 0 ? `[1:a]${audioFilters.join(',')}[pa];` : ''
      const audioLabel = audioFilters.length > 0 ? '[pa]' : '[1:a]'
      const filterComplex = `${audioProcessed}[0:a]${audioLabel}amix=inputs=2:duration=first:normalize=0[aout]`
      args.push(
        '-filter_complex',
        filterComplex,
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-map',
        '0:v:0',
        '-map',
        '[aout]',
        '-shortest',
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
