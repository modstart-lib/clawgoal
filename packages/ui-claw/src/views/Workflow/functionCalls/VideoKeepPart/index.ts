import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoKeepPart',
  title: i18n.global.t('workflowNode.videoKeepPartTitle'),
  icon: '✂️',
  description: i18n.global.t('workflowNode.videoKeepPartDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    action: 'keep',
    times: [{ startMs: 0, endMs: 5000 }],
  },
  inputFields: [
    {
      name: 'Video',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp4', 'avi', 'mov', 'mkv', 'wmv', 'flv', 'webm'],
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
