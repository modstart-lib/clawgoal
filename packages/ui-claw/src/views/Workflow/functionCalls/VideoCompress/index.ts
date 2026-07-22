import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoCompress',
  title: i18n.global.t('workflowNode.videoCompressTitle'),
  icon: '📦',
  description: i18n.global.t('workflowNode.videoCompressDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    codec: 'libx264',
    resolution: '1280x720',
    compressionLevel: 50,
  },
  inputFields: [
    {
      name: 'Video',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp4', 'avi', 'mov', 'mkv', 'wmv'],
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
