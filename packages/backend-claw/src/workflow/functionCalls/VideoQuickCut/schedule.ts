import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import {
  ffprobeGetMediaDuration,
  normalizeTimeRanges,
  runFfmpeg,
  tempPath,
} from '../../../lib/media.js'

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const video = param.runInputs['Video'] as string
    if (!video)
      return {
        status: 'error',
        statusMsg: 'Missing input: Video',
        runOutputs: {},
      }
    const data = param.node.properties.data || {}
    const segments: { start: number; end: number; include: boolean }[] =
      Array.isArray(data.segments) ? data.segments : []
    const selected = segments
      .filter((s) => s.include)
      .map((s) => ({ startMs: s.start, endMs: s.end }))
    if (selected.length === 0) {
      return {
        status: 'error',
        statusMsg: 'No segments selected',
        runOutputs: {},
      }
    }
    const output = tempPath('mp4')
    try {
      const durationMs = await ffprobeGetMediaDuration(video, true)
      const included = normalizeTimeRanges(selected, durationMs)
      if (included.length === 0) {
        return {
          status: 'error',
          statusMsg: 'No valid segments selected',
          runOutputs: {},
        }
      }
      const filterParts: string[] = []
      for (let i = 0; i < included.length; i++) {
        const seg = included[i]
        filterParts.push(
          `[0:v]trim=start=${seg.startMs / 1000}:end=${seg.endMs / 1000},setpts=PTS-STARTPTS[v${i}]`
        )
        filterParts.push(
          `[0:a]atrim=start=${seg.startMs / 1000}:end=${seg.endMs / 1000},asetpts=PTS-STARTPTS[a${i}]`
        )
      }
      const vIn = included.map((_, i) => `[v${i}]`).join('')
      const aIn = included.map((_, i) => `[a${i}]`).join('')
      filterParts.push(`${vIn}concat=n=${included.length}:v=1:a=0[outv]`)
      filterParts.push(`${aIn}concat=n=${included.length}:v=0:a=1[outa]`)
      await runFfmpeg([
        '-i',
        video,
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        '[outv]',
        '-map',
        '[outa]',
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
