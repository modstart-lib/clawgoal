import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'

export default {
  type: 'VideoSubtitle',
  title: i18n.global.t('workflowNode.videoSubtitleTitle'),
  icon: '💬',
  description: i18n.global.t('workflowNode.videoSubtitleDesc'),
  component: ViewComponent,
  inputFields: [
    {
      name: 'Video',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp4'],
    },
    {
      name: 'Subtitle',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['srt'],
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
