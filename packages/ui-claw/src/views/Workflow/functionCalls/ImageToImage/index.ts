import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'

export default {
  type: 'ImageToImage',
  title: i18n.global.t('workflowNode.imageToImageTitle'),
  icon: '🖼️',
  description: i18n.global.t('workflowNode.imageToImageDesc'),
  component: ViewComponent,
  inputFields: [
    {
      name: 'Image',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['png', 'jpg', 'jpeg'],
    },
    { name: 'Prompt', dataType: 'string' as const, widget: 'input' as const },
  ],
  outputFields: [
    {
      name: 'Image',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['png', 'jpg'],
    },
  ],
} satisfies WorkflowNodeDef
