import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { runFfmpeg, tempPath, ffprobeVideoInfo } from '../../../lib/media.js'
import { promises as fs } from 'fs'

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const videos = param.runInputs['Videos']
    const videoArr: string[] = Array.isArray(videos)
      ? (videos as string[])
      : typeof videos === 'string'
        ? [videos]
        : []
    if (videoArr.length === 0) {
      return {
        status: 'error',
        statusMsg: '缺少输入 Videos (视频文件路径数组)',
        runOutputs: {},
      }
    }
    const data = param.node.properties.data || {}
    const transitionEffect = String(data.transitionEffect || 'none')
    const transitionDuration = Number(data.transitionDuration || 500) / 1000
    const output = tempPath('mp4')
    try {
      if (videoArr.length === 1) {
        await runFfmpeg(['-i', videoArr[0], '-c', 'copy', '-y', output])
      } else if (transitionEffect === 'none') {
        const listFile = tempPath('txt')
        await fs.writeFile(
          listFile,
          videoArr.map((v) => `file '${v.replace(/'/g, "'\\''")}' `).join('\n')
        )
        try {
          await runFfmpeg([
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            listFile,
            '-c',
            'copy',
            '-y',
            output,
          ])
        } finally {
          await fs.unlink(listFile).catch(() => {})
        }
      } else {
        // Use xfade transition
        const videoInfos = await Promise.all(
          videoArr.map((v) => ffprobeVideoInfo(v))
        )
        const inputs: string[] = []
        for (const v of videoArr) inputs.push('-i', v)
        const tW = videoInfos[0].width
        const tH = videoInfos[0].height
        const tFps = videoInfos[0].fps
        let filterComplex =
          videoArr
            .map((_, i) => `[${i}:v]scale=${tW}:${tH},fps=${tFps}[s${i}]`)
            .join(';') + ';'
        let cur = '[s0]'
        let idx = 0
        let offset = videoInfos[0].duration - transitionDuration
        for (let i = 1; i < videoArr.length; i++) {
          const out = `[o${idx}]`
          filterComplex += `${cur}[s${i}]xfade=transition=${transitionEffect}:duration=${transitionDuration}:offset=${Math.max(0, offset)}${out};`
          cur = out
          offset += videoInfos[i].duration - transitionDuration
          idx++
        }
        let audioFilter = videoArr.map((_, i) => `[${i}:a]`).join('')
        audioFilter += `concat=n=${videoArr.length}:v=0:a=1[a]`
        filterComplex += audioFilter
        await runFfmpeg([
          ...inputs,
          '-filter_complex',
          filterComplex,
          '-map',
          cur,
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
