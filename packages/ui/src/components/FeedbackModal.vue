<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { AppConfig } from '@/config'
import apiClient from '@/api/client'

defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const iframeHeight = ref(600)
const modalWrapClass = [
  '[&_.ant-modal]:!max-w-[calc(100vw-24px)]',
  '[&_.ant-modal]:!pb-0',
  '[&_.ant-modal-content]:!overflow-hidden',
  '[&_.ant-modal-content]:!rounded-2xl',
  '[&_.ant-modal-content]:!bg-transparent',
  '[&_.ant-modal-content]:!p-0',
  '[&_.ant-modal-body]:!overflow-hidden',
  '[&_.ant-modal-body]:!rounded-2xl',
  '[&_.ant-modal-body]:!p-0',
  '[&_.ant-modal-body]:!leading-none',
  '[&_.ant-modal-close]:!right-2.5',
  '[&_.ant-modal-close]:!top-2.5',
  '[&_.ant-modal-close]:!z-[2]',
  '[&_.ant-modal-close]:!h-8',
  '[&_.ant-modal-close]:!w-8',
  '[&_.ant-modal-close]:!rounded-full',
  '[&_.ant-modal-close]:!bg-white/95',
  '[&_.ant-modal-close]:!shadow-lg',
  '[&_.ant-modal-close-x]:!h-8',
  '[&_.ant-modal-close-x]:!w-8',
  '[&_.ant-modal-close-x]:!leading-8',
].join(' ')

async function handleMessage(e: MessageEvent) {
  if (e.data?.type === 'FeedbackTicket:env') {
    try {
      const res = await apiClient.post('/system/collectEnv')
      e.source?.postMessage(
        { type: 'FeedbackTicket:env', data: res.data.data },
        { targetOrigin: '*' } as any
      )
    } catch {
      e.source?.postMessage({ type: 'FeedbackTicket:env', data: {} }, {
        targetOrigin: '*',
      } as any)
    }
  } else if (e.data?.type === 'FeedbackTicket:log') {
    try {
      const option = e.data.option ?? {}
      const res = await apiClient.post('/system/collectLog', option)
      e.source?.postMessage(
        { type: 'FeedbackTicket:log', data: res.data.data },
        { targetOrigin: '*' } as any
      )
    } catch {
      e.source?.postMessage(
        {
          type: 'FeedbackTicket:log',
          data: { logs: '', startTime: '', endTime: '' },
        },
        { targetOrigin: '*' } as any
      )
    }
  } else if (
    e.data?.type === 'FeedbackTicket:resize' &&
    typeof e.data.height === 'number'
  ) {
    const maxHeight = Math.max(window.innerHeight - 32, 360)
    iframeHeight.value = Math.min(e.data.height, maxHeight)
  }
}

onMounted(() => window.addEventListener('message', handleMessage))
onBeforeUnmount(() => window.removeEventListener('message', handleMessage))
</script>

<template>
  <a-modal
    :wrap-class-name="modalWrapClass"
    width="min(760px, 94vw)"
    :open="open"
    :footer="null"
    :keyboard="true"
    :mask-closable="true"
    @cancel="emit('update:open', false)"
  >
    <iframe
      :src="AppConfig.feedbackUrl"
      class="block w-full min-h-[480px] max-h-[calc(100vh-32px)] overflow-hidden rounded-2xl border-0"
      :height="iframeHeight"
      allow="clipboard-write"
      scrolling="no"
    />
  </a-modal>
</template>
