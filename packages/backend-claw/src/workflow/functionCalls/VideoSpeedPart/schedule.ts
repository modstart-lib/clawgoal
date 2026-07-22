import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import {
  ffmpegCutVideoMs,
  ffmpegConcatVideos,
  ffmpegChangeSpeed,
  ffprobeGetMediaDuration,
  cleanFiles,
  tempPath,
  normalizeTimeRanges,
} from '../../../lib/media.js'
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
    const data = param.node.properties.data || {}
    const times: { startMs: number; endMs: number }[] = Array.isArray(
      data.times
    )
      ? data.times
      : []
    const speed = Math.max(0.25, Number(data.speed ?? 2.0))
    if (times.length === 0) {
      // No speed-change segments: just copy
      const output = tempPath('mp4')
      await fs.copyFile(video, output)
      return { status: 'success', statusMsg: '', runOutputs: { Video: output } }
    }
    const cleans: string[] = []
    try {
      const videoDurationMs = await ffprobeGetMediaDuration(video, true)
      const sorted = normalizeTimeRanges(times, videoDurationMs)
      if (sorted.length === 0) {
        const output = tempPath('mp4')
        await fs.copyFile(video, output)
        return {
          status: 'success',
          statusMsg: '',
          runOutputs: { Video: output },
        }
      }
      const segments: string[] = []
      let lastEndMs = 0
      for (const range of sorted) {
        if (range.startMs > lastEndMs) {
          const seg = await ffmpegCutVideoMs(video, lastEndMs, range.startMs)
          cleans.push(seg)
          segments.push(seg)
        }
        const rawSeg = await ffmpegCutVideoMs(video, range.startMs, range.endMs)
        cleans.push(rawSeg)
        const speedSeg = await ffmpegChangeSpeed(rawSeg, speed)
        cleans.push(speedSeg)
        segments.push(speedSeg)
        lastEndMs = range.endMs
      }
      if (lastEndMs < videoDurationMs) {
        const seg = await ffmpegCutVideoMs(video, lastEndMs, videoDurationMs)
        cleans.push(seg)
        segments.push(seg)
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
