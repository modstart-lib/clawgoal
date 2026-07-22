import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoMark',
  title: i18n.global.t('workflowNode.videoMarkTitle'),
  icon: '🔍',
  description: i18n.global.t('workflowNode.videoMarkDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    borderColor: '#FF0000',
    borderWidth: 4,
    borderOpacity: 1,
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
