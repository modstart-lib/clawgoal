import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoSpeedPart',
  title: i18n.global.t('workflowNode.videoSpeedPartTitle'),
  icon: '⏩',
  description: i18n.global.t('workflowNode.videoSpeedPartDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    speed: 2,
    times: [{ startMs: 0, endMs: 5000 }],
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
