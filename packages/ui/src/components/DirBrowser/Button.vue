<template>
  <div>
    <a-button
      type="text"
      class="dir-browser-entry !flex !h-auto w-full max-w-lg items-center !justify-start gap-2 border border-orange-100 bg-orange-50/70 px-3 py-2 text-left hover:!border-orange-200 hover:!bg-orange-50 dark:border-orange-900/40 dark:bg-orange-950/20 dark:hover:!bg-orange-950/30"
      data-testid="dir-browser-button"
      @click="open = true"
    >
      <span
        class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-orange-100 text-orange-600 dark:bg-orange-900/40 dark:text-orange-300"
      >
        <FolderTree class="w-4 h-4" aria-hidden="true" />
      </span>
      <span class="min-w-0 flex-1">
        <span
          class="block truncate text-sm font-medium text-gray-900 dark:text-gray-100"
        >
          {{ title || $t('agentChat.dirBrowser.title') }}
        </span>
        <span class="block truncate font-mono text-[11px] text-gray-500">
          {{ path }}
        </span>
      </span>
    </a-button>

    <a-modal
      v-model:open="open"
      :title="title || $t('agentChat.dirBrowser.title')"
      width="var(--modal-width-large)"
      :footer="null"
      destroy-on-close
    >
      <div class="h-[70vh]">
        <DirBrowser
          v-if="open"
          :workspace-host-id="workspaceHostId"
          :path="path"
          :title="title"
          :url="url"
          fullscreen
        />
      </div>
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import FolderTree from '~icons/lucide/folder-tree'
import DirBrowser from './index.vue'

defineProps<{
  workspaceHostId: number
  path: string
  title?: string
  url?: string
}>()

const open = ref(false)
</script>

<style scoped>
.dir-browser-entry :deep(span) {
  min-width: 0;
}
</style>
