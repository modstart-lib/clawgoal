import { i18n } from '@/locale'
import type { WorkflowNodeDef } from '../../core/type'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'FileMove',
  title: i18n.global.t('workflowNode.fileMoveTitle'),
  icon: '📦',
  description: i18n.global.t('workflowNode.fileMoveDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  inputFields: [
    {
      name: 'Src',
      title: i18n.global.t('workflowEditor.fileSource'),
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
    {
      name: 'Dest',
      title: i18n.global.t('workflowEditor.fileTarget'),
      dataType: 'string' as const,
      widget: 'input' as const,
    },
  ],
  outputFields: [
    {
      name: 'File',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
  ],
} satisfies WorkflowNodeDef
