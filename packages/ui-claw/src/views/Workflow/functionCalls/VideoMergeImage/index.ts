import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoMergeImage',
  title: i18n.global.t('workflowNode.videoMergeImageTitle'),
  icon: '🖼️',
  description: i18n.global.t('workflowNode.videoMergeImageDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    position: 'start',
    duration: 3,
    animation: 'none',
    zoomPercent: 5,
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
      fileExtensions: ['jpg', 'png'],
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
