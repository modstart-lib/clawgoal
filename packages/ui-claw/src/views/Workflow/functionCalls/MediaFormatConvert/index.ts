import type { WorkflowNodeDef } from '@/components/workflow/editor/core/type'
import { i18n } from '@/locale'
import ViewComponent from './View.vue'
import ConfigComponent from './Config.vue'

export default {
  type: 'MediaFormatConvert',
  title: i18n.global.t('workflowNode.mediaFormatConvertTitle'),
  icon: '🔄',
  description: i18n.global.t('workflowNode.mediaFormatConvertDesc'),
  component: ViewComponent,
  configComponent: ConfigComponent,
  defaultData: {
    targetFormat: 'mp4',
    videoCodec: 'libx264',
    audioCodec: 'aac',
  },
  inputFields: [
    {
      name: 'Value',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: [
        'mp4',
        'mov',
        'avi',
        'mkv',
        'flv',
        'webm',
        'mp3',
        'wav',
        'aac',
        'flac',
        'ogg',
      ],
    },
  ],
  outputFields: [
    {
      name: 'Value',
      dataType: 'string' as const,
      widget: 'filePicker' as const,
      fileExtensions: [
        'mp4',
        'mov',
        'avi',
        'mkv',
        'webm',
        'mp3',
        'wav',
        'aac',
        'flac',
        'ogg',
      ],
    },
  ],
} satisfies WorkflowNodeDef
