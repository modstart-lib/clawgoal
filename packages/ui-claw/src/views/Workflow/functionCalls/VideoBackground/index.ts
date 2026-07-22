import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoBackground',
  title: i18n.global.t('workflowNode.videoBackgroundTitle'),
  icon: '🖼️',
  description: i18n.global.t('workflowNode.videoBackgroundDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    bgColor: '#000000',
    outputWidth: 1920,
    outputHeight: 1080,
  },
  inputFields: [
    {
      name: 'Video',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp4'],
    },
    {
      name: 'Image',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['jpg', 'png', 'jpeg'],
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
