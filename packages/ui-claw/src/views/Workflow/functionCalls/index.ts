/**
 * FunctionCall 子节点——Claw 宿主的工作流媒体处理节点
 *
 * 这些节点通过 FunctionCall 的 functionCallName 字段分发。
 * 每个节点目录包含 index.ts（WorkflowNodeDef）、View.vue（画布视图）、Config.vue（配置面板）。
 */
import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { nodesIconMap } from './nodeIconMap'
import AudioNormal from './AudioNormal'
import Ffmpeg from './Ffmpeg'
import MediaFormatConvert from './MediaFormatConvert'
import VideoCompress from './VideoCompress'
import VideoInfo from './VideoInfo'
import VideoSizeConvert from './VideoSizeConvert'

export const workflowExtensionNodes: WorkflowNodeDef[] = [
  AudioNormal,
  Ffmpeg,
  MediaFormatConvert,
  VideoCompress,
  VideoInfo,
  VideoSizeConvert,
]

export const workflowExtensionNodeIcons = nodesIconMap
