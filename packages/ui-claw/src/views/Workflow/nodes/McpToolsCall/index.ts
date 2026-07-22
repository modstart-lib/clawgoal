import { i18n } from '@/locale'
import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'McpToolsCall',
  title: i18n.global.t('workflowNode.mcpToolsCallTitle'),
  icon: '🔧',
  description: i18n.global.t('workflowNode.mcpToolsCallDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  inputFields: [],
  outputFields: [
    { name: 'Text', dataType: 'string' as const, widget: 'textarea' as const },
    {
      name: 'Image',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
  ],
} satisfies WorkflowNodeDef
