import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'AudioNormal',
  title: i18n.global.t('workflowNode.audioNormalTitle'),
  icon: '🔊',
  description: i18n.global.t('workflowNode.audioNormalDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    normalizationPercentage: 100,
  },
  inputFields: [
    {
      name: 'File',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp4', 'avi', 'mov', 'mp3', 'wav', 'flac'],
    },
  ],
  outputFields: [
    {
      name: 'File',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp4', 'mp3'],
    },
  ],
} satisfies WorkflowNodeDef
