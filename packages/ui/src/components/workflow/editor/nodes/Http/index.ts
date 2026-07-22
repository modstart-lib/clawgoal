import { i18n } from '@/locale'
import type { WorkflowNodeDef } from '../../core/type'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'Http',
  title: i18n.global.t('workflowNode.httpTitle'),
  icon: '🌐',
  description: i18n.global.t('workflowNode.httpDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  inputFields: [],
  outputFields: [
    {
      name: 'Body',
      dataType: 'object' as const,
      widget: 'jsonEditor' as const,
    },
    { name: 'Status', dataType: 'number' as const, widget: 'input' as const },
  ],
} satisfies WorkflowNodeDef
