import { i18n } from '@/locale'
import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'ChatOutput',
  title: i18n.global.t('workflowNode.chatOutputTitle'),
  icon: '💬',
  description: i18n.global.t('workflowNode.chatOutputDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  inputFields: [],
  outputFields: [
    {
      name: 'Text',
      title: 'Text',
      dataType: 'string',
      widget: 'textarea',
    },
    {
      name: 'Images',
      title: 'Images',
      dataType: 'array',
      widget: 'textarea',
    },
    {
      name: 'Files',
      title: 'Files',
      dataType: 'array',
      widget: 'textarea',
    },
  ],
} satisfies WorkflowNodeDef
