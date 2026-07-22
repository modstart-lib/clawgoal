import { i18n } from '@/locale'
import type { WorkflowNodeDef } from '../../core/type'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'FileList',
  title: i18n.global.t('workflowNode.fileListTitle'),
  icon: '📂',
  description: i18n.global.t('workflowNode.fileListDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  inputFields: [
    {
      name: 'Dir',
      title: i18n.global.t('workflowEditor.fileListDir'),
      dataType: 'string' as const,
      widget: 'input' as const,
    },
  ],
  outputFields: [
    {
      name: 'Files',
      dataType: 'array' as const,
      widget: 'fileListPicker' as const,
    },
  ],
} satisfies WorkflowNodeDef
