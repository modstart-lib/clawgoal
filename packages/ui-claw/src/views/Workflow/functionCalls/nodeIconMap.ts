import Film from '~icons/lucide/film'
import Music from '~icons/lucide/music'
import Info from '~icons/lucide/info'
import Package from '~icons/lucide/package'

export const nodesIconMap: Record<string, any> = {
  // 视频/媒体处理节点
  AudioNormal: Music,
  Ffmpeg: Film,
  MediaFormatConvert: Film,
  VideoCompress: Package,
  VideoInfo: Info,
  VideoSizeConvert: Film,
}
