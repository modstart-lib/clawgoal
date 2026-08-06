import type { AgentMessage } from './types'

export const getDemoMessages = (): AgentMessage[] => [
  {
    id: 'demo-1',
    role: 'user',
    parts: [
      { type: 'text', text: '你好！帮我用 TypeScript 重构一下这个项目。' },
    ],
    timestamp: new Date(Date.now() - 300000).toLocaleTimeString(),
  },
  {
    id: 'demo-2',
    role: 'assistant',
    parts: [
      {
        type: 'text',
        text: '好的，我来帮你完成 TypeScript 重构。先读取项目结构，再逐步处理。',
      },
      {
        type: 'stage',
        title: '代码分析',
        status: 'success',
      },
    ],
    timestamp: new Date(Date.now() - 280000).toLocaleTimeString(),
  },
  // Stage — 节点生命周期（running → success）
  {
    id: 'demo-stage-1',
    role: 'assistant',
    parts: [
      {
        type: 'stage',
        title: '代码分析',
        status: 'running',
      },
    ],
    timestamp: new Date(Date.now() - 260000).toLocaleTimeString(),
  },
  {
    id: 'demo-stage-2',
    role: 'assistant',
    parts: [
      {
        type: 'stage',
        title: '代码分析',
        status: 'success',
      },
    ],
    timestamp: new Date(Date.now() - 255000).toLocaleTimeString(),
  },
  // Tool call 卡片 + actionView
  {
    id: 'demo-tool-1',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolName: 'node',
        label: 'node.readFile',
        status: 'success',
        paramsPreview: '{"path":"package.json"}',
      },
      {
        type: 'actionView',
        label: '查看详情',
        data: { toolCallId: 'call-demo-001' },
      },
    ],
    meta: { toolCallId: 'call-demo-001', toolName: 'node' },
    timestamp: new Date(Date.now() - 250000).toLocaleTimeString(),
  },
  {
    id: 'demo-tool-2',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolName: 'shell',
        label: 'shell',
        status: 'success',
        paramsPreview: 'npm install --save-dev typescript ts-node',
      },
      {
        type: 'actionView',
        label: '查看详情',
        data: { toolCallId: 'call-demo-002' },
      },
    ],
    meta: { toolCallId: 'call-demo-002', toolName: 'shell' },
    timestamp: new Date(Date.now() - 240000).toLocaleTimeString(),
  },
  {
    id: 'demo-tool-3',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolName: 'runtime',
        label: 'runtime',
        status: 'running',
        paramsPreview: '转换 src/ 目录下的所有 JS 文件',
      },
    ],
    meta: { toolCallId: 'call-demo-003', toolName: 'runtime' },
    timestamp: new Date(Date.now() - 230000).toLocaleTimeString(),
  },
  {
    id: 'demo-tool-4',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolName: 'node',
        label: 'node.writeFile',
        status: 'error',
      },
      {
        type: 'actionView',
        label: '查看详情',
        data: { toolCallId: 'call-demo-004' },
      },
    ],
    meta: { toolCallId: 'call-demo-004', toolName: 'node' },
    timestamp: new Date(Date.now() - 200000).toLocaleTimeString(),
  },
  // Q&A 示例
  {
    id: 'demo-8',
    role: 'assistant',
    parts: [
      { type: 'text', text: '请确认以下操作：' },
      {
        type: 'ask',
        id: 'demo-ask-1',
        question: '是否覆盖现有配置文件？',
        options: ['是，覆盖', '否，保留'],
        optionActive: 1,
      },
    ],
    timestamp: new Date(Date.now() - 120000).toLocaleTimeString(),
  },
  {
    id: 'demo-9',
    role: 'user',
    parts: [{ type: 'text', text: '是，覆盖' }],
    timestamp: new Date(Date.now() - 100000).toLocaleTimeString(),
  },
  {
    id: 'demo-10',
    role: 'assistant',
    parts: [
      {
        type: 'text',
        text: 'TypeScript 重构完成！共转换 12 个文件，生成 tsconfig.json 和 types/index.ts。',
      },
    ],
    timestamp: new Date(Date.now() - 80000).toLocaleTimeString(),
  },
]
