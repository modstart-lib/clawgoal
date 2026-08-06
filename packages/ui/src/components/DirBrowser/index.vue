<template>
  <div
    class="overflow-hidden border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
    :class="fullscreen ? 'h-full rounded-none border-0' : 'rounded-lg'"
    data-testid="dir-browser"
  >
    <div
      class="flex items-center justify-between gap-3 border-b border-gray-100 px-3 py-2 dark:border-gray-700"
    >
      <div class="min-w-0 flex items-center gap-2">
        <FolderTree class="w-4 h-4 text-orange-500" aria-hidden="true" />
        <div class="min-w-0">
          <div
            class="truncate text-sm font-medium text-gray-900 dark:text-gray-100"
          >
            {{ title || $t('agentChat.dirBrowser.title') }}
          </div>
          <div class="truncate font-mono text-[11px] text-gray-500">
            {{ currentPath }}
          </div>
        </div>
      </div>
      <a-tooltip :title="$t('agentChat.dirBrowser.openPage')">
        <a-button
          type="text"
          class="inline-flex items-center"
          @click="openPage"
        >
          <ExternalLink class="w-4 h-4" aria-hidden="true" />
        </a-button>
      </a-tooltip>
    </div>

    <a-tabs
      v-model:active-key="activeTab"
      class="dir-browser-tabs px-3"
      :class="{ 'dir-browser-tabs-fullscreen': fullscreen }"
    >
      <a-tab-pane key="git" :tab="$t('agentChat.dirBrowser.gitTab')">
        <div class="space-y-2 pb-3">
          <div class="flex items-center justify-between gap-2">
            <div class="min-w-0 flex items-center gap-2 text-sm">
              <GitBranch class="w-4 h-4 text-orange-600" aria-hidden="true" />
              <span class="truncate font-medium">{{
                gitData.branch || $t('agentChat.dirBrowser.noBranch')
              }}</span>
            </div>
            <a-button
              type="text"
              class="inline-flex items-center"
              @click="loadGit"
            >
              <RefreshCw class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </div>
          <div v-if="gitLoading" class="py-6 text-center text-sm text-gray-500">
            {{ $t('agentChat.loading') }}
          </div>
          <div
            v-else-if="gitData.files.length === 0"
            class="py-6 text-center text-sm text-gray-500"
          >
            {{ gitData.error || $t('agentChat.dirBrowser.noChange') }}
          </div>
          <div v-else class="divide-y divide-gray-100 dark:divide-gray-700">
            <div
              v-for="file in gitData.files"
              :key="file.path"
              class="flex items-center gap-2 py-2 text-sm"
            >
              <span class="w-7 shrink-0 font-mono text-orange-600">{{
                file.status
              }}</span>
              <FileCode
                class="w-4 h-4 shrink-0 text-blue-500"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 truncate font-mono">{{
                file.path
              }}</span>
              <span class="shrink-0 font-mono text-green-600"
                >+{{ file.additions }}</span
              >
              <span class="shrink-0 font-mono text-red-600"
                >-{{ file.deletions }}</span
              >
            </div>
          </div>
        </div>
      </a-tab-pane>

      <a-tab-pane key="file" :tab="$t('agentChat.dirBrowser.fileTab')">
        <div class="space-y-2 pb-3">
          <div class="flex items-center gap-2">
            <a-input-search
              v-model:value="keyword"
              :placeholder="$t('agentChat.dirBrowser.searchPlaceholder')"
              @search="loadDir(currentPath)"
            />
            <a-button
              type="text"
              class="inline-flex items-center"
              @click="loadDir(currentPath)"
            >
              <RefreshCw class="w-4 h-4" aria-hidden="true" />
            </a-button>
          </div>
          <div class="rounded border border-gray-100 dark:border-gray-700">
            <a-button
              v-if="canGoUp"
              type="text"
              class="!flex !h-auto w-full items-center gap-2 !justify-start !rounded-none px-3 py-2 text-left text-sm"
              @click="goUp"
            >
              <CornerUpLeft class="w-4 h-4 text-gray-400" aria-hidden="true" />
              <span>..</span>
            </a-button>
            <div
              v-if="dirLoading"
              class="py-6 text-center text-sm text-gray-500"
            >
              {{ $t('agentChat.loading') }}
            </div>
            <div
              v-else-if="filteredEntries.length === 0"
              class="py-6 text-center text-sm text-gray-500"
            >
              {{ dirError || $t('agentChat.dirBrowser.noFile') }}
            </div>
            <template v-else>
              <a-button
                v-for="entry in filteredEntries"
                :key="entry.path"
                type="text"
                class="!flex !h-auto w-full items-center gap-2 !justify-start !rounded-none px-3 py-2 text-left text-sm"
                @click="openEntry(entry)"
              >
                <Folder
                  v-if="entry.type === 'directory'"
                  class="w-4 h-4 shrink-0 text-orange-500"
                  aria-hidden="true"
                />
                <FileText
                  v-else
                  class="w-4 h-4 shrink-0 text-gray-400"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1 truncate">{{ entry.name }}</span>
                <span class="shrink-0 text-xs text-gray-400">{{
                  formatSize(entry.size)
                }}</span>
              </a-button>
            </template>
          </div>
          <div
            v-if="fileContent"
            class="overflow-auto rounded border border-gray-100 bg-gray-50 p-3 font-mono text-xs whitespace-pre-wrap dark:border-gray-700 dark:bg-gray-900"
            :class="fullscreen ? 'max-h-[45vh]' : 'max-h-64'"
          >
            {{ fileContent }}
          </div>
        </div>
      </a-tab-pane>
    </a-tabs>
  </div>
</template>

<script setup lang="ts">
import apiClient from '@/api/client'
import { computed, onMounted, ref, watch } from 'vue'
import CornerUpLeft from '~icons/lucide/corner-up-left'
import ExternalLink from '~icons/lucide/external-link'
import FileCode from '~icons/lucide/file-code'
import FileText from '~icons/lucide/file-text'
import Folder from '~icons/lucide/folder'
import FolderTree from '~icons/lucide/folder-tree'
import GitBranch from '~icons/lucide/git-branch'
import RefreshCw from '~icons/lucide/refresh-cw'

interface DirEntry {
  name: string
  path: string
  type: 'file' | 'directory' | 'other'
  size: number
}

const props = defineProps<{
  workspaceHostId: number
  path: string
  title?: string
  url?: string
  fullscreen?: boolean
}>()

const activeTab = ref('git')
const currentPath = ref(props.path)
const keyword = ref('')
const dirLoading = ref(false)
const gitLoading = ref(false)
const dirError = ref('')
const fileContent = ref('')
const entries = ref<DirEntry[]>([])
const gitData = ref<{
  branch: string
  error: string
  files: Array<{
    path: string
    status: string
    additions: number
    deletions: number
  }>
}>({ branch: '', error: '', files: [] })

const filteredEntries = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw) return entries.value
  return entries.value.filter((entry) => entry.name.toLowerCase().includes(kw))
})

const canGoUp = computed(() => currentPath.value !== props.path)

const loadGit = async () => {
  if (!props.path) return
  gitLoading.value = true
  try {
    const res = await apiClient.post('/claw/dirBrowser/git', {
      workspaceHostId: props.workspaceHostId,
      path: props.path,
    })
    gitData.value = res.data.data
  } catch (e: any) {
    gitData.value = { branch: '', error: e?.message ?? '', files: [] }
  } finally {
    gitLoading.value = false
  }
}

const loadDir = async (path: string) => {
  if (!path) return
  dirLoading.value = true
  dirError.value = ''
  fileContent.value = ''
  try {
    const res = await apiClient.post('/claw/dirBrowser/list', {
      workspaceHostId: props.workspaceHostId,
      path,
    })
    currentPath.value = res.data.data.path
    entries.value = res.data.data.entries ?? []
    dirError.value = res.data.data.error ?? ''
  } catch (e: any) {
    entries.value = []
    dirError.value = e?.message ?? ''
  } finally {
    dirLoading.value = false
  }
}

const readFile = async (path: string) => {
  const res = await apiClient.post('/claw/dirBrowser/read', {
    workspaceHostId: props.workspaceHostId,
    path,
    maxLimits: 20000,
  })
  fileContent.value = res.data.data.content ?? res.data.data.error ?? ''
}

const openEntry = (entry: DirEntry) => {
  if (entry.type === 'directory') {
    loadDir(entry.path)
    return
  }
  readFile(entry.path)
}

const goUp = () => {
  const separator = currentPath.value.includes('\\') ? '\\' : '/'
  const parts = currentPath.value.split(/[\\/]+/).filter(Boolean)
  parts.pop()
  const prefix = currentPath.value.startsWith(separator) ? separator : ''
  const next = `${prefix}${parts.join(separator)}`
  loadDir(next || props.path)
}

const formatSize = (size: number) => {
  if (!size) return ''
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

const openPage = () => {
  const url =
    props.url ||
    `/claw/dirBrowser?workspaceHostId=${props.workspaceHostId}&path=${encodeURIComponent(
      props.path
    )}`
  window.open(url, '_blank')
}

watch(
  () => props.path,
  (path) => {
    currentPath.value = path
    loadDir(path)
    loadGit()
  }
)

onMounted(() => {
  loadGit()
  loadDir(props.path)
})
</script>

<style scoped>
.dir-browser-tabs :deep(.ant-tabs-nav) {
  margin-bottom: 8px;
}

.dir-browser-tabs-fullscreen {
  height: calc(100% - 54px);
}

.dir-browser-tabs-fullscreen :deep(.ant-tabs-content-holder),
.dir-browser-tabs-fullscreen :deep(.ant-tabs-content),
.dir-browser-tabs-fullscreen :deep(.ant-tabs-tabpane) {
  height: 100%;
}
</style>
