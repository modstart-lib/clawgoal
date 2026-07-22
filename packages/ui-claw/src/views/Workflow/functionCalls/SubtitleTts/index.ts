import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'

export default {
  type: 'SubtitleTts',
  title: i18n.global.t('workflowNode.subtitleTtsTitle'),
  icon: '📄',
  description: i18n.global.t('workflowNode.subtitleTtsDesc'),
  component: ViewComponent,
  inputFields: [
    {
      name: 'Srt',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['srt'],
    },
  ],
  outputFields: [
    {
      name: 'Audio',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp3', 'wav'],
    },
  ],
} satisfies WorkflowNodeDef
