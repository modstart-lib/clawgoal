import { i18n } from '@/locale'
import type { WorkflowNodeDef } from '../../core/type'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'SmartRouter',
  title: i18n.global.t('workflowNode.smartRouterTitle'),
  icon: 'navigation',
  description: i18n.global.t('workflowNode.smartRouterDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  inputFields: [
    { name: 'Input', dataType: 'string' as const, widget: 'textarea' as const },
  ],
  outputFields: [
    { name: 'Branch', dataType: 'string' as const, widget: 'input' as const },
  ],
} satisfies WorkflowNodeDef
