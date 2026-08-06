/**
 * 工作流事件定义 — 统一入口
 *
 * 所有模块的事件通过 #if TYPE_XXX 条件编译在此文件中统一注册。
 * 新增模块事件时，在此文件中添加对应的 #if TYPE_XXX 块。
 *
 * 该文件导出 claw 模块的事件提供者，供 api/routes/event.ts 注册使用。
 */

import {
  type EventGroup,
  type EventProvider,
} from '../../../event/eventProvider.js'

/**
 * 获取所有 Claw 工作流事件分组
 */
export function getWorkflowEventGroups(): EventGroup[] {
  const groups: EventGroup[] = []

  groups.push(
    {
      name: 'message',
      title: '消息流',
      events: [
        {
          name: 'claw:message:incoming',
          title: '用户消息到达',
          description: '任意渠道收到用户消息时触发',
          params: [
            'agentId',
            'chatId',
            'content',
            'userId',
            'channelId',
            'sessionId',
            'source',
          ],
        },
        {
          name: 'claw:message:outgoing',
          title: '回复消息就绪',
          description: 'Agent 回复消息准备发送时触发',
          params: [
            'agentId',
            'chatId',
            'content',
            'userId',
            'channelId',
            'source',
            'sessionId',
          ],
        },
        {
          name: 'claw:message:typing',
          title: '打字指示',
          description: 'Agent 正在处理消息、即将回复时触发',
          params: ['agentId', 'chatId', 'channelId'],
        },
        {
          name: 'claw:message:accepted',
          title: '消息已持久化',
          description: '用户消息写入数据库后触发（仅 Web 渠道）',
          params: ['correlationId', 'messageId', 'sessionId', 'agentId'],
        },
      ],
    },
    {
      name: 'agent',
      title: 'Agent 生命周期',
      events: [
        {
          name: 'claw:agent:started',
          title: 'Agent 启动',
          description: 'Agent 机器人启动时触发',
          params: ['agentId', 'agentTitle'],
        },
        {
          name: 'claw:agent:stopped',
          title: 'Agent 停止',
          description: 'Agent 机器人停止时触发',
          params: ['agentId', 'agentTitle'],
        },
        {
          name: 'claw:agent:maxRoundsReached',
          title: '达到最大工具轮次',
          description: 'Agent 达到最大工具调用轮次时触发',
          params: ['agentId', 'chatId', 'channelId', 'userId', 'sessionId'],
        },
        {
          name: 'claw:agent:continueRounds',
          title: '继续 Agent 循环',
          description: '用户请求继续 Agent 循环时触发',
          params: ['agentId', 'chatId', 'channelId', 'sessionId'],
        },
        {
          name: 'claw:agent:updated',
          title: 'Agent 配置更新',
          description: 'Agent 配置信息更新时触发',
          params: ['agentId'],
        },
      ],
    },
    {
      name: 'tool',
      title: '工具执行',
      events: [
        {
          name: 'claw:tool:start',
          title: '工具开始执行',
          description: '任意工具开始执行时触发',
          params: [
            'agentId',
            'chatId',
            'toolName',
            'toolCallId',
            'params',
            'channelId',
          ],
        },
        {
          name: 'claw:tool:end',
          title: '工具执行完成',
          description: '任意工具执行完成时触发',
          params: [
            'agentId',
            'chatId',
            'toolName',
            'toolCallId',
            'success',
            'durationMs',
            'result',
            'channelId',
          ],
        },
        {
          name: 'claw:tool:progress',
          title: '工具进度更新',
          description: '工具执行过程中报告进度时触发',
          params: [
            'agentId',
            'chatId',
            'toolName',
            'toolCallId',
            'stepId',
            'stepTitle',
            'stepStatus',
            'stepContent',
          ],
        },
      ],
    },
    {
      name: 'channel',
      title: '渠道适配器',
      events: [
        {
          name: 'claw:channel:connected',
          title: '渠道连接成功',
          description: '渠道适配器成功连接到外部平台时触发',
          params: ['channelId', 'channelTitle', 'channelType'],
        },
        {
          name: 'claw:channel:disconnected',
          title: '渠道连接断开',
          description: '渠道适配器断开连接时触发',
          params: ['channelId', 'channelTitle', 'channelType'],
        },
        {
          name: 'claw:channel:error',
          title: '渠道错误',
          description: '渠道适配器遇到错误时触发',
          params: ['channelId', 'channelTitle', 'error'],
        },
        {
          name: 'claw:channel:configChanged',
          title: '渠道配置变更',
          description: '渠道配置创建或更新时触发',
          params: ['channelId'],
        },
        {
          name: 'claw:channel:configDeleted',
          title: '渠道配置删除',
          description: '渠道配置被删除时触发',
          params: ['channelId'],
        },
      ],
    },
    {
      name: 'workflow',
      title: '工作流',
      events: [
        {
          name: 'claw:workflow:start',
          title: '工作流开始执行',
          description: '工作流图开始执行时触发',
          params: [
            'agentId',
            'chatId',
            'sessionId',
            'workflowName',
            'workflowId',
          ],
        },
        {
          name: 'claw:workflow:end',
          title: '工作流执行完成',
          description: '工作流图执行完成（成功/暂停/中止）时触发',
          params: ['agentId', 'chatId', 'sessionId', 'workflowName'],
        },
        {
          name: 'claw:agentMessage:updated',
          title: 'Agent 消息更新',
          description: 'Agent 消息内容被更新时触发',
          params: ['agentId', 'sessionId', 'msgId', 'content'],
        },
      ],
    },
    {
      name: 'cron',
      title: '定时任务',
      events: [
        {
          name: 'claw:cron:start',
          title: '定时任务开始执行',
          description: 'Cron 定时任务开始执行时触发',
          params: ['cronId', 'cronTitle', 'agentId'],
        },
        {
          name: 'claw:cron:end',
          title: '定时任务执行完成',
          description: 'Cron 定时任务执行完成时触发',
          params: [
            'cronId',
            'cronTitle',
            'agentId',
            'status',
            'result',
            'durationMs',
          ],
        },
      ],
    },
    {
      name: 'task',
      title: '任务',
      events: [
        {
          name: 'claw:task:updated',
          title: '任务状态变更',
          description: '任务状态或处理信息更新时触发',
          params: ['taskId', 'status', 'processing'],
        },
        {
          name: 'claw:task:paused',
          title: '任务暂停',
          description: '任务因等待用户输入而暂停时触发',
          params: ['taskId', 'agentId', 'sessionId'],
        },
      ],
    },
    {
      name: 'session',
      title: '会话',
      events: [
        {
          name: 'claw:session:clear',
          title: '清除会话历史',
          description: '用户请求清除 Agent 会话记忆时触发',
          params: ['agentId', 'sessionId'],
        },
      ],
    },
    {
      name: 'asks',
      title: '询问交互',
      events: [
        {
          name: 'claw:asks:answered',
          title: '询问已回答',
          description: '用户回答了询问表单时触发',
          params: ['agentId', 'sessionId', 'msgId', 'content'],
        },
      ],
    },
    {
      name: 'workspaceHost',
      title: 'WorkspaceHost',
      events: [
        {
          name: 'claw:workspaceHost:connected',
          title: 'WorkspaceHost 连接',
          description: '远程 WorkspaceHost 通过 WebSocket 连接时触发',
          params: ['workspaceHostId', 'workspaceHostTitle'],
        },
        {
          name: 'claw:workspaceHost:disconnected',
          title: 'WorkspaceHost 断开',
          description: '远程 WorkspaceHost 断开连接时触发',
          params: ['workspaceHostId', 'workspaceHostTitle'],
        },
        {
          name: 'claw:workspaceHost:aiExecutorsChanged',
          title: 'Agent工具变更',
          description: 'WorkspaceHost 的 Agent工具列表变化时触发',
          params: ['workspaceHostId', 'workspaceHostTitle'],
        },
      ],
    },
    {
      name: 'mcp',
      title: 'MCP 服务',
      events: [
        {
          name: 'claw:mcp:connected',
          title: 'MCP 连接成功',
          description: 'MCP 服务器连接成功时触发',
          params: ['mcpId', 'mcpName'],
        },
        {
          name: 'claw:mcp:disconnected',
          title: 'MCP 连接断开',
          description: 'MCP 服务器连接断开时触发',
          params: ['mcpId', 'mcpName'],
        },
      ],
    },
    {
      name: 'error',
      title: '错误',
      events: [
        {
          name: 'claw:bot:error',
          title: '机器人错误',
          description: '系统组件遇到错误时触发',
          params: ['agentId', 'chatId', 'error'],
        },
      ],
    }
  )

  return groups
}

/**
 * Claw 事件提供者 — 注册到全局 event provider 体系
 *
 * 在 backend/src/api/routes/event.ts 中通过 #if TYPE_CLAW 条件注册。
 */
export const clawEventProvider: EventProvider = {
  moduleName: 'claw',
  getGroups: getWorkflowEventGroups,
}
