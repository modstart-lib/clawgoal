<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { AppConfig } from '../config'
import { useUserRemote } from '../composables/userRemote.ts'
import apiClient from '../api/client.ts'
import { eventBus } from '../utils/eventBus.ts'

const props = withDefaults(
  defineProps<{
    defaultPage?: string
    init?: boolean
    frameClass?: string
    title?: string
  }>(),
  {
    init: false,
    frameClass: 'w-full h-full border-0',
    title: 'User Login',
  }
)

const emit = defineEmits<{
  load: []
  resize: [height: number]
}>()

const URL_MAP: Record<string, string> = {
  '/app_manager/user': '/member',
}

const iframeUrl = buildIframeUrl()
const iframeRef = ref<HTMLIFrameElement | null>(null)

function buildIframeUrl() {
  const user = useUserRemote()
  const base = `${AppConfig.baseUrl}/app_manager/user`
  const params = new URLSearchParams()
  if (props.init) params.set('init', '1')
  if (user.apiToken) params.set('api_token', user.apiToken)
  const page = props.defaultPage ?? (props.init ? '' : 'Login')
  if (page) params.set('page', page)
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

function handleMessage(event: MessageEvent) {
  if (event.origin !== AppConfig.baseUrl) return
  if (event.source !== iframeRef.value?.contentWindow) return

  const data = event.data
  if (data?.type !== 'AppManagerEvent') return

  const user = useUserRemote()
  if (data.event === 'userUpdate') {
    if (data.apiToken && data.memberUserId) {
      const apiData = {
        apiToken: data.apiToken,
        memberUserId: data.memberUserId,
        username: data.username,
        avatar: data.avatar,
      }
      user.setUserData(apiData)
      syncUserData(apiData).then(() => {
        user.fetchProfile()
        eventBus.emit('remoteUser:updated', {})
      })
    } else if (!data.apiToken && !data.memberUserId) {
      user.clearUserData()
      eventBus.emit('remoteUser:updated', {})
    }
  } else if (data.event === 'openUrl') {
    const rawUrl = data.url as string
    if (!rawUrl) return
    try {
      const urlObj = new URL(rawUrl)
      const mapped = URL_MAP[urlObj.pathname]
      if (mapped) urlObj.pathname = mapped
      let finalUrl = urlObj.href
      if (urlObj.origin === AppConfig.baseUrl && user.apiToken) {
        urlObj.searchParams.set('api_token', user.apiToken)
        finalUrl = urlObj.href
      }
      window.open(finalUrl, '_blank')
    } catch {
      window.open(rawUrl, '_blank')
    }
  } else if (
    (data.event === 'resize' || data.event === 'heightChange') &&
    typeof data.height === 'number'
  ) {
    emit('resize', data.height)
  }
}

async function syncUserData(apiData: Record<string, unknown>) {
  try {
    await apiClient.post('/userRemote/sync', { apiData })
  } catch {
    // ignore sync errors
  }
}

function handleLoad() {
  emit('load')
}

onMounted(() => {
  window.addEventListener('message', handleMessage)
})

onBeforeUnmount(() => {
  window.removeEventListener('message', handleMessage)
})
</script>

<template>
  <iframe
    ref="iframeRef"
    :src="iframeUrl"
    :class="frameClass"
    :title="title"
    scrolling="no"
    @load="handleLoad"
  />
</template>
