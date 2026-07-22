import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import {
  ffmpegCutVideoMs,
  ffmpegConcatVideos,
  ffprobeGetMediaDuration,
  cleanFiles,
  normalizeTimeRanges,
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
        statusMsg: '缺少输入 Video (视频文件路径)',
        runOutputs: {},
      }
    const data = param.node.properties.data || {}
    const action = String(data.action || 'keep') as 'keep' | 'remove'
    const times: { startMs: number; endMs: number }[] = Array.isArray(
      data.times
    )
      ? data.times
      : []
    if (times.length === 0) {
      return {
        status: 'error',
        statusMsg: 'Missing config: times array',
        runOutputs: {},
      }
    }
    const cleans: string[] = []
    try {
      const videoDurationMs = await ffprobeGetMediaDuration(video, true)
      const sorted = normalizeTimeRanges(times, videoDurationMs)
      if (sorted.length === 0) {
        return {
          status: 'error',
          statusMsg: 'No valid segments to process',
          runOutputs: {},
        }
      }
      const segments: string[] = []
      if (action === 'keep') {
        for (const r of sorted) {
          const seg = await ffmpegCutVideoMs(video, r.startMs, r.endMs)
          cleans.push(seg)
          segments.push(seg)
        }
      } else {
        let lastEndMs = 0
        for (const r of sorted) {
          if (r.startMs > lastEndMs) {
            const seg = await ffmpegCutVideoMs(video, lastEndMs, r.startMs)
            cleans.push(seg)
            segments.push(seg)
          }
          lastEndMs = r.endMs
        }
        if (lastEndMs < videoDurationMs) {
          const seg = await ffmpegCutVideoMs(video, lastEndMs, videoDurationMs)
          cleans.push(seg)
          segments.push(seg)
        }
      }
      if (segments.length === 0) {
        return {
          status: 'error',
          statusMsg: 'No segments to process',
          runOutputs: {},
        }
      }
      const output = await ffmpegConcatVideos(segments)
      return { status: 'success', statusMsg: '', runOutputs: { Video: output } }
    } catch (e: any) {
      return {
        status: 'error',
        statusMsg: e.message || String(e),
        runOutputs: {},
      }
    } finally {
      await cleanFiles(cleans)
    }
  },
} satisfies FunctionCallSchedule
