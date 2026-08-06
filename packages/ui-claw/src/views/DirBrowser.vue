<template>
  <div class="h-screen bg-gray-50 dark:bg-gray-900">
    <DirBrowser
      :workspace-host-id="workspaceHostId"
      :path="path"
      :title="$t('agentChat.dirBrowser.title')"
      fullscreen
    />
  </div>
</template>

<script setup lang="ts">
import DirBrowser from '@/components/DirBrowser/index.vue'
import { testActionSet, testActionUnset } from '@/utils/test'
import { onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'

const route = useRoute()
const workspaceHostId = ref(Number(route.query.workspaceHostId ?? -1))
const path = ref(String(route.query.path ?? ''))

onMounted(() => {
  testActionSet('page.ready', () => true)
})

onUnmounted(() => {
  testActionUnset('page.ready')
})
</script>
