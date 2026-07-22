import { registerFunctionCallSchedule } from '../../../../backend/src/workflow/nodes/FunctionCall/schedule.js'
import { extendScheduleMap } from '../../../../backend/src/workflow/engine.js'
import AudioNormalSchedule from './AudioNormal/schedule.js'
import FfmpegSchedule from './Ffmpeg/schedule.js'
import MediaFormatConvertSchedule from './MediaFormatConvert/schedule.js'
import VideoCompressSchedule from './VideoCompress/schedule.js'
import VideoInfoSchedule from './VideoInfo/schedule.js'
import VideoSizeConvertSchedule from './VideoSizeConvert/schedule.js'

const flowNodeSchedules = {
  AudioNormal: AudioNormalSchedule,
  Ffmpeg: FfmpegSchedule,
  MediaFormatConvert: MediaFormatConvertSchedule,
  VideoCompress: VideoCompressSchedule,
  VideoInfo: VideoInfoSchedule,
  VideoSizeConvert: VideoSizeConvertSchedule,
}

export function registerFlowNodes() {
  for (const [name, schedule] of Object.entries(flowNodeSchedules)) {
    registerFunctionCallSchedule(name, schedule)
    extendScheduleMap(name, schedule)
  }
}
