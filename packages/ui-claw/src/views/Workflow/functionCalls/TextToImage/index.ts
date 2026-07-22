import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'TextToImage',
  title: i18n.global.t('workflowNode.textToImageTitle'),
  icon: '🎨',
  description: i18n.global.t('workflowNode.textToImageDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    width: 1024,
    height: 1024,
    n: 1,
  },
  inputFields: [
    {
      name: 'Prompt',
      dataType: 'string' as const,
      widget: 'textarea' as const,
    },
  ],
  outputFields: [
    {
      name: 'Image',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['png', 'jpg'],
    },
    {
      name: 'ImageUrl',
      dataType: 'string' as const,
      widget: 'input' as const,
    },
  ],
} satisfies WorkflowNodeDef
