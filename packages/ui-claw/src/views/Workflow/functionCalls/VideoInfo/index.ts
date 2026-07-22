import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'

export default {
  type: 'VideoInfo',
  title: i18n.global.t('workflowNode.videoInfoTitle'),
  icon: 'ℹ️',
  description: i18n.global.t('workflowNode.videoInfoDesc'),
  component: ViewComponent,
  inputFields: [
    {
      name: 'File',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp4', 'avi', 'mov', 'mkv', 'flv', 'wmv'],
    },
  ],
  outputFields: [
    {
      name: 'Value',
      dataType: 'object' as const,
      widget: 'jsonEditor' as const,
    },
  ],
} satisfies WorkflowNodeDef
