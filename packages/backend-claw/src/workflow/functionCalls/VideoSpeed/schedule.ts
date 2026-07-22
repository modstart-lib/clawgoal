import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { runFfmpeg, tempPath } from '../../../lib/media.js'

function buildAtempoFilters(speed: number): string {
  const filters: string[] = []
  let s = Math.max(0.01, speed)
  while (s > 2.0 + 1e-6) {
    filters.push('atempo=2.0')
    s /= 2.0
  }
  while (s < 0.5 - 1e-6) {
    filters.push('atempo=0.5')
    s *= 2.0
  }
  filters.push(`atempo=${s.toFixed(6)}`)
  return filters.join(',')
}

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
    const speed = Math.max(0.25, Number(data.speed ?? 1.0))
    const output = tempPath('mp4')
    try {
      const vFilter = `setpts=${(1 / speed).toFixed(6)}*PTS`
      const aFilter = buildAtempoFilters(speed)
      await runFfmpeg([
        '-i',
        video,
        '-filter_complex',
        `[0:v]${vFilter}[v];[0:a]${aFilter}[a]`,
        '-map',
        '[v]',
        '-map',
        '[a]',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '18',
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
} satisfies FunctionCallSchedule
