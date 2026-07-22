import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoQuickCut',
  title: i18n.global.t('workflowNode.videoQuickCutTitle'),
  icon: '✂️',
  description: i18n.global.t('workflowNode.videoQuickCutDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    segments: [{ start: 0, end: 5000, include: true }],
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
