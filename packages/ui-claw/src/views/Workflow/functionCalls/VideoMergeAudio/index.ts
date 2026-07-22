import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoMergeAudio',
  title: i18n.global.t('workflowNode.videoMergeAudioTitle'),
  icon: '🎵',
  description: i18n.global.t('workflowNode.videoMergeAudioDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    volume: 100,
    loopAudio: true,
    fadeInTime: 0,
    fadeOutTime: 0,
  },
  inputFields: [
    {
      name: 'Video',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp4'],
    },
    {
      name: 'Audio',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp3', 'wav'],
    },
  ],
  outputFields: [
    {
      name: 'Video',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp4'],
    },
  ],
} satisfies WorkflowNodeDef
