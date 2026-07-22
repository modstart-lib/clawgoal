import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'

export default {
  type: 'SoundReplace',
  title: i18n.global.t('workflowNode.soundReplaceTitle'),
  icon: '🎵',
  description: i18n.global.t('workflowNode.soundReplaceDesc'),
  component: ViewComponent,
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
    {
      name: 'Srt',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['srt'],
    },
  ],
} satisfies WorkflowNodeDef
