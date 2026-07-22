import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
} from '../../../../../backend/src/workflow/type.js'
import type { FunctionCallSchedule } from '../../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { ffprobeVideoInfo } from '../../../lib/media.js'

export default {
  async run(
    _controller: NodeRunController,
    param: NodeRunParam
  ): Promise<NodeRunResult> {
    const video = param.runInputs['File'] as string
    if (!video) {
      return {
        status: 'error',
        statusMsg: '缺少输入 File (视频文件路径)',
        runOutputs: {},
      }
    }
    try {
      const info = await ffprobeVideoInfo(video)
      return {
        status: 'success',
        statusMsg: '',
        runOutputs: {
          Value: {
            width: info.width,
            height: info.height,
            duration: info.duration,
            fps: info.fps,
          },
        },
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
