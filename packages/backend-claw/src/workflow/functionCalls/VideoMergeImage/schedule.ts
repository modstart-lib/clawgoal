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
    const video = param.runInputs['Video'] as string
    const image = param.runInputs['Image'] as string
    if (!video)
      return {
        status: 'error',
        statusMsg: '缺少输入 Video (视频文件路径)',
        runOutputs: {},
      }
    if (!image)
      return {
        status: 'error',
        statusMsg: '缺少输入 Image (图片文件路径)',
        runOutputs: {},
      }
    const data = param.node.properties.data || {}
    const position = String(data.position || 'start') as 'start' | 'end'
    const duration = Number(data.duration ?? 3)
    const animation = String(data.animation || 'none') as 'none' | 'zoom'
    const zoomPercent = Number(data.zoomPercent || 0)
    const output = tempPath('mp4')
    const imageVideo = tempPath('mp4')
    try {
      const videoInfo = await ffprobeVideoInfo(video)
      let vf = `fps=${videoInfo.fps.toFixed(3)}`
      if (animation === 'zoom' && zoomPercent > 0) {
        const totalFrames = Math.floor(duration * videoInfo.fps)
        const zoomExpr = `1+${(zoomPercent / 100).toFixed(6)}*on/${totalFrames}`
        vf += `,zoompan=z='${zoomExpr}':d=${totalFrames}:x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':s=${videoInfo.width}x${videoInfo.height}`
      } else {
        vf += `,scale=${videoInfo.width}:${videoInfo.height}:force_original_aspect_ratio=decrease,pad=${videoInfo.width}:${videoInfo.height}:(ow-iw)/2:(oh-ih)/2`
      }
      await runFfmpeg([
        '-loop',
        '1',
        '-i',
        image,
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=44100:cl=stereo',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '18',
        '-c:a',
        'aac',
        '-t',
        String(duration),
        '-pix_fmt',
        'yuv420p',
        '-vf',
        vf,
        '-shortest',
        '-y',
        imageVideo,
      ])
      const inputs =
        position === 'start' ? [imageVideo, video] : [video, imageVideo]
      await runFfmpeg([
        '-i',
        inputs[0],
        '-i',
        inputs[1],
        '-filter_complex',
        '[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]',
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
        '-r',
        String(videoInfo.fps.toFixed(3)),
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
    } finally {
      await fs.unlink(imageVideo).catch(() => {})
    }
  },
} satisfies FunctionCallSchedule
