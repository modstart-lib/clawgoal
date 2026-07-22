<script setup lang="ts">
import { ref, watch, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { Globe, Terminal, Zap } from 'lucide-vue-next'
import { getMcpList } from '@/claw/api/mcp'
import type { McpRow } from '@/claw/api/mcp'
import MCPParamEditor from '@/claw/components/MCPParamEditor.vue'

const { t } = useI18n()

const props = defineProps<{ node: any; properties: any }>()
const emit = defineEmits<{ 'update:properties': [val: any] }>()

// ─── MCP server list ────────────────────────────────────────────────────
const mcpList = ref<McpRow[]>([])
const loading = ref(false)

async function loadMcpList() {
  loading.value = true
  try {
    mcpList.value = await getMcpList()
  } catch {
    // silent
  } finally {
    loading.value = false
  }
}

onMounted(loadMcpList)

// Servers available for HTTP calling: connected + (http or sse type)
const availableServers = computed(() =>
  mcpList.value.filter(
    (m) =>
      m.enable === 1 &&
      m.status === 'connected' &&
      (m.type === 'http' || m.type === 'sse')
  )
)

// ─── Local state ────────────────────────────────────────────────────────
const selectedMcpId = ref<number | null>(null)
const serverUrl = ref('')
const selectedTool = ref('')
const authorization = ref('') // simple Bearer token string
const args = ref<Record<string, any>>({})

// Tool schema when a tool is selected
const toolsMap = ref<
  Record<
    string,
    { name: string; description: string; inputSchema: Record<string, any> }
  >
>({})

watch(
  () => props.properties,
  (p) => {
    const d = p?.data || {}
    selectedMcpId.value = d.mcpId ?? null
    serverUrl.value = d.serverUrl || ''
    selectedTool.value = d.selectedTool || ''

    // Handle authorization: old format (string) or new format (object)
    const auth = d.authorization
    if (typeof auth === 'string') {
      authorization.value = auth
    } else if (auth && typeof auth === 'object') {
      authorization.value = auth.token || ''
    } else {
      authorization.value = ''
    }

    args.value = d.args && typeof d.args === 'object' ? { ...d.args } : {}

    // Build tools map from selected MCP server
    if (selectedMcpId.value) {
      const mcp = mcpList.value.find((m) => m.id === selectedMcpId.value)
      if (mcp?.tools) {
        const map: Record<string, any> = {}
        for (const tool of mcp.tools) {
          map[tool.name] = tool
        }
        toolsMap.value = map
      }
    }
  },
  { immediate: true }
)

function sync() {
  emit('update:properties', {
    data: {
      mcpId: selectedMcpId.value,
      serverUrl: serverUrl.value,
      selectedTool: selectedTool.value,
      authorization:
        typeof authorization.value === 'string' && authorization.value
          ? { type: 'bearer', token: authorization.value }
          : authorization.value || undefined,
      args: { ...args.value },
    },
    // Keep inputFields empty when using data.args
    inputFields: [],
  })
}

// ─── MCP server selection ───────────────────────────────────────────────
function getServerUrl(mcp: McpRow): string {
  if (!mcp.config) return ''
  const cfg = mcp.config as any
  return cfg.url || ''
}

function onMcpServerChange(mcpId: number) {
  const mcp = mcpList.value.find((m) => m.id === mcpId)
  if (!mcp) return
  selectedMcpId.value = mcpId
  serverUrl.value = getServerUrl(mcp)
  selectedTool.value = ''

  // Build tools map
  const map: Record<string, any> = {}
  if (mcp.tools) {
    for (const tool of mcp.tools) {
      map[tool.name] = tool
    }
  }
  toolsMap.value = map
  args.value = {}
  sync()
}

function onToolChange(tool: string) {
  selectedTool.value = tool
  // Reset args when tool changes
  args.value = {}
  sync()
}

// Tool names for the current server
const toolNames = computed(() => Object.keys(toolsMap.value))

// Selected tool schema
const selectedToolSchema = computed<Record<string, any> | null>(() => {
  if (!selectedTool.value) return null
  return toolsMap.value[selectedTool.value]?.inputSchema || null
})

function getMcpTypeIcon(type: string) {
  if (type === 'stdio') return Terminal
  if (type === 'sse') return Zap
  return Globe
}
</script>

<template>
  <div class="p-2 space-y-2">
    <!-- MCP Server selector -->
    <div>
      <div class="text-xs text-gray-500 mb-1">
        {{ t('workflowEditor.mcpServer') }}
      </div>
      <a-select
        :value="selectedMcpId"
        class="w-full"
        :placeholder="t('workflowEditor.mcpSelectServer')"
        :loading="loading"
        @change="onMcpServerChange"
      >
        <a-select-option
          v-for="mcp in availableServers"
          :key="mcp.id"
          :value="mcp.id"
        >
          <div class="flex items-center gap-1.5">
            <component
              :is="getMcpTypeIcon(mcp.type)"
              class="w-3.5 h-3.5 text-gray-400 shrink-0"
              aria-hidden="true"
            />
            <span>{{ mcp.title }}</span>
            <span class="text-gray-400 text-[10px] font-mono"
              >({{ mcp.name }})</span
            >
          </div>
        </a-select-option>
      </a-select>
      <!-- Show manual URL input if no server selected -->
      <a-input
        v-if="!selectedMcpId"
        v-model:value="serverUrl"
        placeholder="http://localhost:3001"
        class="mt-1"
        @change="sync"
      />
    </div>

    <!-- Tool selector -->
    <div>
      <div class="text-xs text-gray-500 mb-1">
        {{ t('workflowEditor.mcpTool') }}
      </div>
      <a-select
        :value="selectedTool"
        class="w-full"
        :placeholder="t('workflowEditor.mcpSelectTool')"
        :disabled="!serverUrl && !selectedMcpId"
        :not-found-content="t('workflowEditor.mcpNoTools')"
        @change="onToolChange"
      >
        <a-select-option v-for="name in toolNames" :key="name" :value="name">
          <div class="flex items-center gap-1.5">
            <span class="font-mono text-xs">{{ name }}</span>
            <span
              v-if="toolsMap[name]?.description"
              class="text-gray-400 text-[10px] truncate max-w-[180px]"
              >{{ toolsMap[name].description }}</span
            >
          </div>
        </a-select-option>
      </a-select>
      <!-- Manual tool name input fallback -->
      <a-input
        v-if="!selectedTool && !toolNames.length"
        v-model:value="selectedTool"
        placeholder="tool_name"
        class="mt-1"
        @change="sync"
      />
    </div>

    <!-- Authorization -->
    <div>
      <div class="text-xs text-gray-500 mb-1">
        {{ t('workflowEditor.mcpAuthorization') }}
      </div>
      <a-input
        v-model:value="authorization"
        placeholder="Bearer ..."
        @change="sync"
      />
    </div>

    <!-- Tool args: MCPParamEditor -->
    <div v-if="selectedTool">
      <MCPParamEditor
        :schema="selectedToolSchema ?? undefined"
        :model-value="args"
        @update:model-value="
          (val) => {
            args = val
            sync()
          }
        "
      />
    </div>
  </div>
</template>
