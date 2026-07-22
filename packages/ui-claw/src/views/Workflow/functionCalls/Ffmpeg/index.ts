import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'Ffmpeg',
  title: i18n.global.t('workflowNode.ffmpegTitle'),
  icon: '🎬',
  description: i18n.global.t('workflowNode.ffmpegDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    commands: ['-i {input1} -c copy {output1}'],
    outputExt: 'mp4',
  },
  inputFields: [
    {
      name: 'File1',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
    {
      name: 'File2',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
    {
      name: 'File3',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
    {
      name: 'File4',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
    {
      name: 'File5',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
  ],
  outputFields: [
    {
      name: 'Output1',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
    {
      name: 'Output2',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
    {
      name: 'Output3',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
    {
      name: 'Output4',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
    {
      name: 'Output5',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
    },
  ],
} satisfies WorkflowNodeDef
