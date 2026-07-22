import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'

export default {
  type: 'LongTextTts',
  title: i18n.global.t('workflowNode.longTextTtsTitle'),
  icon: '📝',
  description: i18n.global.t('workflowNode.longTextTtsDesc'),
  component: ViewComponent,
  inputFields: [
    { name: 'Text', dataType: 'string' as const, widget: 'input' as const },
  ],
  outputFields: [
    {
      name: 'Audio',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: ['mp3', 'wav'],
    },
  ],
} satisfies WorkflowNodeDef
