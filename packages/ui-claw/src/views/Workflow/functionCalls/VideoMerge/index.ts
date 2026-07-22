import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'VideoMerge',
  title: i18n.global.t('workflowNode.videoMergeTitle'),
  icon: '🎬',
  description: i18n.global.t('workflowNode.videoMergeDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    transitionEffect: 'none',
    transitionDuration: 500,
  },
  inputFields: [
    {
      name: 'Videos',
      dataType: 'array' as const,
      widget: 'fileListPicker' as const,
      fileExtensions: ['mp4', 'avi', 'mov', 'mkv'],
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
