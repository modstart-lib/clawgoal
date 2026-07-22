import { i18n } from '@/locale'
import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'Asks',
  title: i18n.global.t('workflowNode.asksTitle'),
  icon: '❓',
  description: i18n.global.t('workflowNode.asksDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  inputFields: [],
  outputFields: [
    { name: 'choice', dataType: 'string' as const, widget: 'input' as const },
  ],
} satisfies WorkflowNodeDef
