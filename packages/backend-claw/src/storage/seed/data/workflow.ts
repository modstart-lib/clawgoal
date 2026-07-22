import path from 'path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const PROJECT_ROOT = path.resolve(path.dirname(__filename), '../../../../../..')
export const WORKFLOW_DEMO_DIR = path.join(
  PROJECT_ROOT,
  'storage/claw-demo-workflow'
)
export const WORKFLOW_DEMO_SOURCE = path.join(WORKFLOW_DEMO_DIR, 'source.txt')
export const WORKFLOW_DEMO_COPY = path.join(WORKFLOW_DEMO_DIR, 'copy.txt')
export const WORKFLOW_DEMO_MOVED = path.join(WORKFLOW_DEMO_DIR, 'moved.txt')
export const WORKFLOW_DEMO_VIDEO = path.join(PROJECT_ROOT, 'demo/mp4.mp4')
export const WORKFLOW_DEMO_SRT = path.join(WORKFLOW_DEMO_DIR, 'test.srt')

function node(
  id: string,
  type: string,
  index: number,
  title: string,
  options: {
    inputFields?: any[]
    outputFields?: any[]
    outputs?: Array<{ id: string; type?: string; label?: string }>
    data?: Record<string, unknown>
    x?: number
    y?: number
  } = {}
) {
  return {
    id,
    type,
    x: options.x ?? 120 + index * 260,
    y: options.y ?? 160,
    properties: {
      width: 220,
      height: 80,
      title,
      icon: '',
      status: 'idle',
      inputFields: options.inputFields ?? [],
      outputFields: options.outputFields ?? [],
      inputs: type === 'Start' ? [] : [{ id: 'in', type: 'left' }],
      outputs: options.outputs ?? [{ id: 'out', type: 'right' }],
      data: options.data ?? {},
    },
  }
}

function edge(
  index: number,
  source: string,
  target: string,
  sourceAnchorId = 'out'
) {
  return {
    id: `edge_${index}`,
    type: 'flow',
    sourceNodeId: source,
    targetNodeId: target,
    sourceAnchorId,
    targetAnchorId: 'in',
  }
}

export const smokeWorkflow = {
  id: 1001,
  name: 'clawDemoSmokeWorkflow',
  title: 'Claw 演示工作流',
  description: '覆盖可离线运行的基础节点，供 dev-seed 后一键测试工作流执行。',
  agentIds: [2, 13, 14, 15],
  data: {
    status: 'idle',
    nodes: [
      node('start', 'Start', 0, '开始', {
        inputFields: [
          {
            name: 'Value',
            dataType: 'string',
            widget: 'input',
            value: 'hello-123',
          },
        ],
        outputFields: [{ name: 'Value', dataType: 'string', widget: 'input' }],
      }),
      node('js', 'JsRunner', 1, '转大写', {
        inputFields: [{ name: 'Value', dataType: 'string', widget: 'input' }],
        outputFields: [{ name: 'Value', dataType: 'string', widget: 'input' }],
        data: { code: 'return String(input).toUpperCase()' },
      }),
      node('regex', 'RegexExtract', 2, '提取数字', {
        inputFields: [{ name: 'Value', dataType: 'string', widget: 'input' }],
        outputFields: [{ name: 'Value', dataType: 'string', widget: 'input' }],
        data: { regex: 'HELLO-(\\d+)' },
      }),
      node('variable', 'Variable', 3, '保存变量', {
        data: {
          variables: [
            { name: 'demoNumber', value: '${提取数字.Value}' },
            { name: 'demoDir', value: WORKFLOW_DEMO_DIR },
          ],
        },
      }),
      node('if', 'Condition', 4, '判断数字', {
        outputs: [
          { id: 'ok', type: 'right' },
          { id: 'else', type: 'right' },
        ],
        data: {
          conditions: [
            {
              id: 'ok',
              label: 'ok',
              type: 'simple',
              value1: '${demoNumber}',
              operator: '==',
              value2: '123',
            },
          ],
        },
      }),
      node('random', 'RandomValue', 5, '随机取值', {
        outputFields: [{ name: 'Value', dataType: 'string', widget: 'input' }],
        data: { values: ['alpha', 'beta', 'gamma'] },
      }),
      node('copy', 'FileCopy', 6, '复制文件', {
        inputFields: [
          {
            name: 'Src',
            title: '源',
            dataType: 'string',
            widget: 'filePicker',
            value: WORKFLOW_DEMO_SOURCE,
          },
          {
            name: 'Dest',
            title: '目标',
            dataType: 'string',
            widget: 'filePicker',
            value: WORKFLOW_DEMO_COPY,
          },
        ],
        outputFields: [
          { name: 'File', dataType: 'string', widget: 'filePicker' },
        ],
        data: { overwrite: true },
      }),
      node('move', 'FileMove', 7, '移动文件', {
        inputFields: [
          {
            name: 'Src',
            title: '源',
            dataType: 'string',
            widget: 'filePicker',
            value: WORKFLOW_DEMO_COPY,
          },
          {
            name: 'Dest',
            title: '目标',
            dataType: 'string',
            widget: 'filePicker',
            value: WORKFLOW_DEMO_MOVED,
          },
        ],
        outputFields: [
          { name: 'File', dataType: 'string', widget: 'filePicker' },
        ],
        data: { overwrite: true },
      }),
      node('list', 'FileList', 8, '列出文件', {
        inputFields: [
          {
            name: 'Dir',
            title: '目录',
            dataType: 'string',
            widget: 'filePicker',
            value: WORKFLOW_DEMO_DIR,
          },
        ],
        outputFields: [
          { name: 'Files', dataType: 'array', widget: 'fileListPicker' },
        ],
        data: { ext: '.txt' },
      }),
      node('delay', 'Delay', 9, '等待', {
        data: { ms: 1 },
      }),
    ],
    edges: [
      edge(1, 'start', 'js'),
      edge(2, 'js', 'regex'),
      edge(3, 'regex', 'variable'),
      edge(4, 'variable', 'if'),
      edge(5, 'if', 'random', 'ok'),
      edge(6, 'random', 'copy'),
      edge(7, 'copy', 'move'),
      edge(8, 'move', 'list'),
      edge(9, 'list', 'delay'),
    ],
    viewPositionX: 0,
    viewPositionY: 0,
    viewScale: 1,
  },
}

const displayTypes = [
  {
    id: 'start',
    type: 'Start',
    title: 'Start',
    inputFields: [
      {
        name: 'Text',
        dataType: 'string',
        widget: 'input',
        value: 'hello-123',
        defaultValue: 'hello-123',
      },
      {
        name: 'LongText',
        dataType: 'string',
        widget: 'textarea',
        value: 'Claw demo long text',
        defaultValue: 'Claw demo long text',
      },
      {
        name: 'Mode',
        dataType: 'string',
        widget: 'select',
        value: 'demo',
        defaultValue: 'demo',
        selectOptions: ['demo', 'prod'],
      },
      {
        name: 'Tags',
        dataType: 'array',
        widget: 'multiSelect',
        value: ['alpha', 'beta'],
        defaultValue: ['alpha', 'beta'],
        selectOptions: ['alpha', 'beta', 'gamma'],
      },
      {
        name: 'Meta',
        dataType: 'object',
        widget: 'jsonEditor',
        value: { level: 1, enabled: true },
        defaultValue: { level: 1, enabled: true },
      },
      {
        name: 'Items',
        dataType: 'array',
        widget: 'jsonEditor',
        value: ['one', 'two'],
        defaultValue: ['one', 'two'],
      },
    ],
    outputFields: [
      { name: 'Text', dataType: 'string', widget: 'input' },
      { name: 'LongText', dataType: 'string', widget: 'textarea' },
      { name: 'Mode', dataType: 'string', widget: 'select' },
      { name: 'Tags', dataType: 'array', widget: 'multiSelect' },
      { name: 'Meta', dataType: 'object', widget: 'jsonEditor' },
      { name: 'Items', dataType: 'array', widget: 'jsonEditor' },
    ],
  },
  {
    id: 'llm',
    type: 'LLM',
    title: 'LLM',
    inputFields: [
      {
        name: 'Prompt',
        dataType: 'string',
        widget: 'textarea',
        value:
          '请总结 ${Start.Text} / ${Start.LongText} / ${Start.Mode} / ${Start.Tags} / ${Start.Meta} / ${Start.Items}',
      },
    ],
    outputFields: [
      { name: 'Text', dataType: 'string', widget: 'input' },
      { name: 'Json', dataType: 'object', widget: 'jsonEditor' },
    ],
    data: { model: 'llmpx|default' },
  },
  {
    id: 'ifYes',
    type: 'Condition',
    title: 'Condition If',
    outputs: [
      { id: 'if', type: 'right', label: 'If' },
      { id: 'else', type: 'right', label: 'Else' },
    ],
    data: {
      conditions: [
        {
          id: 'if',
          label: 'If',
          type: 'simple',
          value1: '${Start.Text}',
          operator: '==',
          value2: 'hello-123',
        },
      ],
    },
  },
  {
    id: 'js',
    type: 'JsRunner',
    title: 'JsRunner',
    inputFields: [
      {
        name: 'Value',
        dataType: 'string',
        widget: 'input',
        value: '${Start.Text}:${Start.Mode}',
      },
    ],
    outputFields: [{ name: 'Value', dataType: 'string', widget: 'input' }],
    data: { code: 'function (input) { return String(input).toUpperCase() }' },
  },
  {
    id: 'variable',
    type: 'Variable',
    title: 'Variable',
    data: {
      variables: [
        { name: 'demoText', value: '${JsRunner.Value}' },
        { name: 'demoMode', value: '${Start.Mode}' },
        { name: 'demoTags', value: '${Start.Tags}' },
        { name: 'demoMeta', value: '${Start.Meta}' },
        { name: 'demoDir', value: WORKFLOW_DEMO_DIR },
      ],
    },
  },
  {
    id: 'random',
    type: 'RandomValue',
    title: 'RandomValue',
    outputFields: [{ name: 'Value', dataType: 'string', widget: 'input' }],
    data: { values: ['HELLO-123'] },
  },
  {
    id: 'regex',
    type: 'RegexExtract',
    title: 'RegexExtract',
    inputFields: [
      {
        name: 'Value',
        dataType: 'string',
        widget: 'input',
        value: '${RandomValue.Value}',
      },
    ],
    outputFields: [{ name: 'Value', dataType: 'string', widget: 'input' }],
    data: { regex: 'HELLO-(\\d+)' },
  },
  {
    id: 'copy',
    type: 'FileCopy',
    title: 'FileCopy',
    inputFields: [
      {
        name: 'Src',
        title: '源',
        dataType: 'string',
        widget: 'filePicker',
        value: WORKFLOW_DEMO_SOURCE,
      },
      {
        name: 'Dest',
        title: '目标',
        dataType: 'string',
        widget: 'filePicker',
        value: WORKFLOW_DEMO_COPY,
      },
    ],
    outputFields: [{ name: 'File', dataType: 'string', widget: 'filePicker' }],
    data: { overwrite: true },
  },
  {
    id: 'move',
    type: 'FileMove',
    title: 'FileMove',
    inputFields: [
      {
        name: 'Src',
        title: '源',
        dataType: 'string',
        widget: 'filePicker',
        value: WORKFLOW_DEMO_COPY,
      },
      {
        name: 'Dest',
        title: '目标',
        dataType: 'string',
        widget: 'filePicker',
        value: WORKFLOW_DEMO_MOVED,
      },
    ],
    outputFields: [{ name: 'File', dataType: 'string', widget: 'filePicker' }],
    data: { overwrite: true },
  },
  {
    id: 'list',
    type: 'FileList',
    title: 'FileList',
    inputFields: [
      {
        name: 'Dir',
        title: '目录',
        dataType: 'string',
        widget: 'filePicker',
        value: WORKFLOW_DEMO_DIR,
      },
    ],
    outputFields: [
      { name: 'Files', dataType: 'array', widget: 'fileListPicker' },
    ],
    data: { ext: '.txt' },
  },
  {
    id: 'mcp',
    type: 'McpToolsCall',
    title: 'McpToolsCall',
    outputFields: [
      { name: 'Text', dataType: 'string', widget: 'textarea' },
      { name: 'Image', dataType: 'string', widget: 'filePicker' },
    ],
    data: {
      serverUrl:
        'data:application/json,{"result":{"content":[{"type":"text","text":"mcp ok"}]}}',
      selectedTool: 'demo',
    },
  },
  {
    id: 'http',
    type: 'Http',
    title: 'Http',
    outputFields: [
      { name: 'Body', dataType: 'object', widget: 'jsonEditor' },
      { name: 'Status', dataType: 'string', widget: 'input' },
    ],
    data: {
      url: 'data:application/json,{"ok":true,"source":"claw-demo"}',
      method: 'GET',
    },
  },
  {
    id: 'httpPolling',
    type: 'HttpPolling',
    title: 'HttpPolling',
    outputFields: [
      { name: 'Body', dataType: 'object', widget: 'jsonEditor' },
      { name: 'Status', dataType: 'number', widget: 'input' },
      { name: 'Attempts', dataType: 'number', widget: 'input' },
    ],
    data: {
      url: 'data:application/json,{"status":"done","value":"polling-ok"}',
      method: 'GET',
      interval: 100,
      maxRetries: 3,
      conditionCode: 'ctx.body.status === "done"',
    },
  },
  {
    id: 'delay',
    type: 'Delay',
    title: 'Delay',
    data: { ms: 1 },
  },
  {
    id: 'asks',
    type: 'Asks',
    title: 'Asks',
    outputs: [{ id: 'ok', type: 'right', label: '继续' }],
    data: {
      selectedChoice: 'ok',
      options: [{ id: 'ok', label: '继续' }],
    },
  },
  {
    id: 'chatOutput',
    type: 'ChatOutput',
    title: 'ChatOutput',
    outputFields: [
      { name: 'Text', dataType: 'string', widget: 'textarea' },
      { name: 'Images', dataType: 'array', widget: 'jsonEditor' },
      { name: 'Files', dataType: 'array', widget: 'jsonEditor' },
    ],
    data: {
      outputs: [{ type: 'text', value: '全节点展示输出：${Start.Text}' }],
    },
  },
  {
    id: 'router',
    type: 'SmartRouter',
    title: 'SmartRouter',
    inputFields: [
      {
        name: 'Input',
        dataType: 'string',
        widget: 'textarea',
        value: 'next ${Start.Text} ${Start.Mode}',
      },
    ],
    outputs: [
      { id: 'next', type: 'right', label: 'next' },
      { id: 'default', type: 'right', label: '默认' },
    ],
    outputFields: [{ name: 'Branch', dataType: 'string', widget: 'input' }],
    data: {
      model: 'default',
      routeTo: 'next',
      branches: [{ id: 'next', name: 'next', description: 'next' }],
    },
  },
  {
    id: 'ifNo',
    type: 'Condition',
    title: 'Condition Else',
    outputs: [
      { id: 'if', type: 'right', label: 'If' },
      { id: 'else', type: 'right', label: 'Else' },
    ],
    data: {
      conditions: [
        {
          id: 'if',
          label: 'If',
          type: 'simple',
          value1: '${Start.Mode}',
          operator: '==',
          value2: 'prod',
        },
      ],
    },
  },
]

// ===== Stable FunctionCall nodes =====
const DEMO_MP4 = path.join(PROJECT_ROOT, 'demo/mp4.mp4')
const DEMO_MP3 = path.join(PROJECT_ROOT, 'demo/mp3.mp3')

const fcTypes: Array<{
  id: string
  type: string
  title: string
  inputFields: any[]
  data: Record<string, any>
}> = [
  { id: 'fc_an', type: 'FunctionCall', title: 'AudioNormal', inputFields: [{ name: 'File', dataType: 'string', widget: 'filePicker', value: DEMO_MP3 }], data: { functionCallName: 'AudioNormal', normalizationPercentage: 50 } },
  { id: 'fc_mfc', type: 'FunctionCall', title: 'MediaFormatConvert', inputFields: [{ name: 'Value', dataType: 'string', widget: 'filePicker', value: DEMO_MP4 }], data: { functionCallName: 'MediaFormatConvert', targetFormat: 'avi' } },
  { id: 'fc_vcmp', type: 'FunctionCall', title: 'VideoCompress', inputFields: [{ name: 'Video', dataType: 'string', widget: 'filePicker', value: DEMO_MP4 }], data: { functionCallName: 'VideoCompress', resolution: '640x368', compressionLevel: 30 } },
  { id: 'fc_vinf', type: 'FunctionCall', title: 'VideoInfo', inputFields: [{ name: 'File', dataType: 'string', widget: 'filePicker', value: DEMO_MP4 }], data: { functionCallName: 'VideoInfo' } },
  { id: 'fc_vsc', type: 'FunctionCall', title: 'VideoSizeConvert', inputFields: [{ name: 'Video', dataType: 'string', widget: 'filePicker', value: DEMO_MP4 }], data: { functionCallName: 'VideoSizeConvert', targetWidth: 320, targetHeight: 240, fillMode: 'black' } },
  { id: 'fc_ff', type: 'FunctionCall', title: 'Ffmpeg', inputFields: [{ name: 'File1', dataType: 'string', widget: 'filePicker', value: DEMO_MP4 }], data: { functionCallName: 'Ffmpeg', commands: ['-i {input1} -c copy -y {output1}'], outputExt: 'mp4' } },
]

const SYSTEM_COLS = 6
const systemNodeCount = displayTypes.length
const fcStartIndex = systemNodeCount

function buildFcNode(item: typeof fcTypes[0], i: number) {
  const fcIdx = fcStartIndex + i
  const col = fcIdx % SYSTEM_COLS
  const row = Math.floor(fcIdx / SYSTEM_COLS)
  return node(`display_${item.id}`, item.type, fcIdx, item.title, {
    inputFields: item.inputFields,
    data: item.data,
    x: 120 + col * 330,
    y: 130 + row * 240,
  })
}

export const allNodeWorkflow = {
  id: 1002,
  title: 'Claw 全节点展示工作流',
  description: '包含全部系统节点和稳定可用的 FunctionCall 节点。用于 dev-seed 后查看所有节点类型、自动排版效果和离线执行状态。',
  agentIds: [2, 13, 14, 15],
  data: {
    status: 'idle',
    nodes: [
      ...displayTypes.map((item, index) =>
        node(`display_${item.id}`, item.type, index, item.title, {
          inputFields: item.inputFields,
          outputFields: item.outputFields,
          outputs: item.outputs,
          data: item.data,
          x: 120 + (index % SYSTEM_COLS) * 330,
          y: 130 + Math.floor(index / SYSTEM_COLS) * 240,
        })
      ),
      ...fcTypes.map((item, i) => buildFcNode(item, i)),
    ],
    edges: [
      // System node chain edges
      ...displayTypes.slice(1).map((item, index) => {
        const source = displayTypes[index]
        const sourceAnchorId =
          source.id === 'ifYes'
            ? 'if'
            : source.id === 'router'
              ? 'next'
              : source.id === 'ifNo'
                ? 'else'
                : source.id === 'asks'
                  ? 'ok'
                  : 'out'
        return edge(
          index + 1,
          `display_${source.id}`,
          `display_${item.id}`,
          sourceAnchorId
        )
      }),
      // Broadcast all FunctionCall nodes from Http (non-router, outputs
      // {Body, Status} which don't conflict with FC node input field names)
      ...fcTypes.map((item, i) =>
        edge(100 + i, 'display_http', `display_${item.id}`, 'out')
      ),
    ],
    viewPositionX: 0,
    viewPositionY: 0,
    viewScale: 1,
  },
}

export const workflows = [smokeWorkflow, allNodeWorkflow]
