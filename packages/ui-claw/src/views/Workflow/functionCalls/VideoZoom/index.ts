import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoZoom',
  title: i18n.global.t('workflowNode.videoZoomTitle'),
  icon: '🔭',
  description: i18n.global.t('workflowNode.videoZoomDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    zoomFactor: 1.5,
    cropX: -1,
    cropY: -1,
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
