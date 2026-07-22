import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoSizeConvert',
  title: i18n.global.t('workflowNode.videoSizeConvertTitle'),
  icon: '📐',
  description: i18n.global.t('workflowNode.videoSizeConvertDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    targetWidth: 1920,
    targetHeight: 1080,
    fillMode: 'black',
  },
  inputFields: [
    {
      name: 'Video',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp4'],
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
