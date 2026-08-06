/**
 * Claw SQLite 种子数据
 * 使用 better-sqlite3 直接操作 data/db/database.db，与 mock 数据保持一致
 * 供 seed/index.ts 调用，共享统一的 seed 入口
 */

import { promises as fs } from 'fs'
import { runMigrations } from '../../../../backend/src/storage/migrate.js'
import {
  getSharedDb,
  makeSqlHelper,
} from '../../../../backend/src/storage/sqlite.js'
import { getUser, setUser } from '../../memory/index.js'
import { buildMigrations } from '../sqlite/migrate.js'
import { buildInitSql } from '../sqlite/schema.js'
import { agents } from './data/agent.js'
import { channels } from './data/channel.js'
import { tasks as clawTasks } from './data/clawTask.js'
import { cronLogs, cronTasks } from './data/cron.js'
import { mcps } from './data/mcp.js'
import { metricDefs, metricItems } from './data/metric.js'
import { dailyStats } from './data/model.js'
import { notes } from './data/note.js'
import { projects } from './data/project.js'
import { projectTodos } from './data/projectTodo.js'
import { taskJobs } from './data/task_jobs.js'
import { wikis } from './data/wiki.js'
import {
  WORKFLOW_DEMO_DIR,
  WORKFLOW_DEMO_SOURCE,
  WORKFLOW_DEMO_SRT,
  workflows,
} from './data/workflow.js'
import { workspaceHosts } from './data/workspaceHost.js'

/** 将 agent mock id ('agent-001') 映射为数字 id (从 2 开始，跳过 supervisor id=1) */
function agentMockIdToNumeric(
  mockId: string | null | undefined
): number | null {
  if (!mockId) return null
  const match = mockId.match(/(\d+)$/)
  if (!match) return null
  return parseInt(match[1], 10) + 1
}

/** 将 claw_task mock status 映射为 DB status */
function mapClawTaskStatus(s: string): string {
  const m: Record<string, string> = {
    success: 'success',
    successChecking: 'success',
    running: 'draft',
    pending: 'draft',
    asking: 'asking',
    fail: 'failed',
    failed: 'failed',
    canceled: 'canceled',
    queue: 'queue',
    draft: 'draft',
  }
  return m[s] ?? 'draft'
}

/** 打开或创建 Claw SQLite 数据库，初始化表结构 */
async function openClawDb() {
  const db = getSharedDb()
  db.exec(buildInitSql())

  await runMigrations(buildMigrations(db))

  return db
}

export interface ClawSeedCounts {
  agents: number
  channels: number
  mcps: number
  workspaceHosts: number
  cronTasks: number
  cronLogs: number
  clawTasks: number
  clawSubTasks: number
  projects: number
  events: number
  todos: number
  notes: number
  wikis: number
  modelLogs: number
  metric: number
  metricItems: number
  workflows: number
  chatSessions: number
  chatMessages: number
}

function createAgentChatDemoData(prep: ReturnType<typeof makeSqlHelper>): {
  sessions: number
  messages: number
} {
  const agentId = 1 // 嬴政（supervisor）
  const sessionId = 900001
  const turnId = 900001
  const workflowLogId = 900001
  const now = Date.now()
  const createdAt = new Date(now).toISOString()

  const insertSession = prep(`
      INSERT OR REPLACE INTO claw_agent_session
        (id, created_at, updated_at, tenant_id, user_id, agent_id, title, message_count, data)
      VALUES
        ($id, $createdAt, $createdAt, 1, 1, $agentId, $title, $messageCount, '{}')
    `)
  const insertTurn = prep(`
      INSERT OR REPLACE INTO claw_agent_turn
        (id, created_at, updated_at, tenant_id, user_id, agent_id, session_id, source, status, user_message_id, assistant_message_id)
      VALUES
        ($id, $createdAt, $createdAt, 1, 1, $agentId, $sessionId, 'web', 'done', $userMessageId, $assistantMessageId)
    `)
  const insertMessage = prep(`
      INSERT OR REPLACE INTO claw_agent_message
        (id, created_at, updated_at, tenant_id, user_id, agent_id, session_id, turn_id, role, status, content, is_clear)
      VALUES
        ($id, $createdAt, $createdAt, 1, 1, $agentId, $sessionId, $turnId, $role, 'done', $content, 0)
    `)
  const insertWorkflowLog = prep(`
      INSERT OR REPLACE INTO claw_workflow_log
        (id, created_at, updated_at, tenant_id, user_id, workflow_id, workflow_name, name, seq_id, data, logs,
         status, status_msg, start_time, end_time, session_id, task_id, agent_id)
      VALUES
        ($id, $createdAt, $createdAt, 1, 1, 0, $workflowName, $name, 1, $data, $logs,
         'success', 'done', $startTime, $endTime, $sessionId, 0, $agentId)
    `)

  insertWorkflowLog.run({
    id: workflowLogId,
    createdAt,
    workflowName: 'programer.coder',
    name: '程序员 / 编码',
    data: JSON.stringify({
      nodes: [
        {
          id: 'start',
          type: 'Start',
          x: 120,
          y: 120,
          properties: { title: '开始', status: 'success' },
        },
        {
          id: 'coder',
          type: 'AgentModel',
          x: 340,
          y: 120,
          properties: { title: '编码', status: 'success' },
        },
      ],
      edges: [
        {
          id: 'edge-start-coder',
          type: 'polyline',
          sourceNodeId: 'start',
          targetNodeId: 'coder',
          properties: {},
        },
      ],
    }),
    logs: '[INFO] workflow_execute programer.coder started\n[INFO] workspace_host_execute done\n',
    startTime: now - 5000,
    endTime: now - 1000,
    sessionId,
    agentId,
  })

  const insertTool = prep(`
      INSERT OR REPLACE INTO claw_agent_tool
        (id, created_at, updated_at, tenant_id, user_id, agent_id, session_id,
         tool_call_id, tool_name, title, meta, params, status, duration_ms, result, logs, msg_id)
      VALUES
        ($id, $createdAt, $createdAt, 1, 1, $agentId, $sessionId,
         $toolCallId, $toolName, $title, $meta, $params, $status, $durationMs, $result, $logs, $msgId)
    `)
  insertTool.run({
    id: 900001,
    createdAt,
    agentId,
    sessionId,
    toolCallId: 'seed-tool-project-read',
    toolName: 'project_read',
    title: '读取项目上下文',
    meta: JSON.stringify({
      toolCallId: 'seed-tool-project-read',
      toolName: 'project_read',
      label: 'project_read.context',
    }),
    params: JSON.stringify({ scope: 'agent-chat' }),
    status: 'success',
    durationMs: 320,
    result: JSON.stringify({ files: ['package.json', 'src/router/index.ts'] }),
    logs: '[tool:start] project_read scope=agent-chat\n[read] package.json (2.1KB)\n[read] src/router/index.ts (4.8KB)\n[tool:end] success 320ms',
    msgId: 900003,
  })
  insertTool.run({
    id: 900002,
    createdAt,
    agentId,
    sessionId,
    toolCallId: 'seed-tool-workflow',
    toolName: 'workflow_execute',
    title: '执行编码工作流',
    meta: JSON.stringify({
      toolCallId: 'seed-tool-workflow',
      toolName: 'workflow_execute',
      label: 'workflow_execute',
    }),
    params: JSON.stringify({ workflow_name: 'programer.coder' }),
    status: 'success',
    durationMs: 4200,
    result: JSON.stringify({
      workflow_name: 'programer.coder',
      logId: workflowLogId,
      status: 'success',
    }),
    logs: '[tool:start] workflow_execute workflow_name=programer.coder\n[workflow] 节点 start 执行完成\n[workflow] 节点 coder 调用模型生成代码\n[workflow] 节点 coder 执行完成\n[tool:end] success 4200ms',
    msgId: 900004,
  })

  // 消息列表：覆盖所有 Part 类型
  const messages = [
    // ── Turn 1: 用户问题 ──────────────────────────────────────────────────
    {
      id: 900001,
      role: 'user',
      content: {
        text: '帮我实现 AgentChat 的各类消息类型，包括工具调用、工作流、选项、建议和文件预览。',
        timestamp: now - 12000,
      },
    },
    // ── text + images + files ─────────────────────────────────────────────
    {
      id: 900002,
      role: 'assistant',
      content: {
        text: '好的，我先读取上下文，再执行编码工作流。',
        images: [
          {
            name: 'workflow-preview.png',
            url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP8z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
            size: 128000,
          },
        ],
        files: [
          {
            name: 'change-summary.md',
            size: 2048,
            type: 'text/markdown',
            url: '/api/user_temp_file/claw-agent-chat-demo.md',
          },
        ],
        timestamp: now - 11000,
      },
    },
    // ── stage（纯阶段，不带 toolCallId）─────────────────────────────────
    {
      id: 900003,
      role: 'assistant',
      content: {
        stage: {
          title: 'Read project context',
          status: 'success',
          success: 'Found package and route information.',
        },
        meta: {
          toolCallId: 'seed-tool-project-read',
          toolName: 'project_read',
          label: 'project_read.context',
          detail: '{"scope":"agent-chat"}',
        },
        timestamp: now - 10000,
      },
    },
    // ── stage + workflow_execute（带 toolCallId）──────────────────────────
    {
      id: 900004,
      role: 'assistant',
      content: {
        stage: {
          title: 'programer.coder',
          status: 'success',
          success: JSON.stringify({
            workflow_name: 'programer.coder',
            logId: workflowLogId,
            status: 'success',
          }),
        },
        meta: {
          toolCallId: 'seed-tool-workflow',
          toolName: 'workflow_execute',
          label: 'workflow_execute',
          detail: '{"workflow_name":"programer.coder"}',
        },
        timestamp: now - 9000,
      },
    },
    // ── workflow card ─────────────────────────────────────────────────────
    {
      id: 900005,
      role: 'assistant',
      content: {
        workflow: {
          name: 'programer.coder',
          title: '程序员 / 编码',
          status: 'success',
          logId: workflowLogId,
          summary: '编码工作流已完成，共修改 3 个文件。',
        },
        timestamp: now - 8000,
      },
    },
    // ── preview（文件预览按钮）───────────────────────────────────────────
    {
      id: 900006,
      role: 'assistant',
      content: {
        text: '这是生成的摘要文件，点击可预览：',
        preview: {
          type: 'md',
          name: 'change-summary.md',
          content:
            '## 变更摘要\n\n- 新增 `AgentChat` 组件\n- 优化文件附件展示\n- 修复 `asks` 折叠问题\n',
        },
        timestamp: now - 7000,
      },
    },
    // ── asks（交互选项）──────────────────────────────────────────────────
    {
      id: 900007,
      role: 'assistant',
      content: {
        text: '请选择下一步操作：',
        asks: [
          {
            id: 'seed-ask-001',
            question: '是否需要运行测试用例？',
            options: [
              { label: '运行全量测试', value: 'full' },
              { label: '仅运行相关测试', value: 'partial' },
              { label: '跳过', value: 'skip' },
            ],
            optionActive: 0,
          },
        ],
        timestamp: now - 6000,
      },
    },
    // ── suggests（快捷回复建议）──────────────────────────────────────────
    {
      id: 900008,
      role: 'assistant',
      content: {
        text: '任务已完成，你可以继续：',
        suggests: [
          { text: '查看生成的代码', checked: false },
          { text: '运行测试', checked: false },
          { text: '提交代码', checked: false },
        ],
        timestamp: now - 5000,
      },
    },
  ]

  insertSession.run({
    id: sessionId,
    createdAt,
    agentId,
    title: 'AgentChat 全类型消息演示',
    messageCount: messages.length,
  })
  insertTurn.run({
    id: turnId,
    createdAt,
    agentId,
    sessionId,
    userMessageId: 900001,
    assistantMessageId: 900008,
  })
  for (const item of messages) {
    insertMessage.run({
      id: item.id,
      createdAt,
      agentId,
      sessionId,
      turnId,
      role: item.role,
      content: JSON.stringify(item.content),
    })
  }

  return { sessions: 1, messages: messages.length }
}

/**
 * 创建 Claw 演示数据，返回各表插入数量
 */
export async function createClawDemoData(): Promise<ClawSeedCounts> {
  const db = await openClawDb()
  const prep = makeSqlHelper(db, (q) => q)

  let cronCount = 0
  let cronLogCount = 0
  let eventCount = 0
  let modelLogCount = 0
  let workflowCount = 0
  let chatSessionCount = 0
  let chatMessageCount = 0

  await fs.mkdir(WORKFLOW_DEMO_DIR, { recursive: true })
  await fs.writeFile(
    WORKFLOW_DEMO_SOURCE,
    'hello-123\nClaw demo workflow seed file\n',
    'utf8'
  )
  await fs.writeFile(
    WORKFLOW_DEMO_SRT,
    '1\n00:00:01,000 --> 00:00:03,000\n测试字幕内容\n\n2\n00:00:04,000 --> 00:00:06,000\n字幕第二行\n',
    'utf8'
  )

  // ── MCPs ──────────────────────────────────────────────────────────────────
  const insertMcp = prep(`
      INSERT OR REPLACE INTO claw_mcp
        (id, created_at, updated_at, tenant_id, user_id, name, title, type, enable, config, status, description)
      VALUES
        ($id, $createdAt, $createdAt, 1, 1, $name, $title, $type, $enable, $config, $status, $description)
    `)
  for (const m of mcps) {
    insertMcp.run({
      id: m.id,
      createdAt: m.createdAt,
      name: m.name,
      title: m.title,
      type: m.type,
      enable: m.enable,
      config: m.config,
      status: m.status,
      description: m.description ?? null,
    })
  }

  // ── Channels ──────────────────────────────────────────────────────────────
  const insertChannel = prep(`
      INSERT OR REPLACE INTO claw_channel
        (id, created_at, updated_at, title, enable, is_global, type, config, status)
      VALUES
        ($id, $createdAt, $createdAt, $title, $enable, $isGlobal, $type, $config, $status)
    `)
  for (const c of channels) {
    insertChannel.run({
      id: c.id,
      createdAt: c.createdAt,
      title: c.title,
      enable: c.enable ? 1 : 0,
      isGlobal: c.isGlobal ? 1 : 0,
      type: c.type,
      config: JSON.stringify(c.config),
      status: c.status,
    })
  }

  // ── Agents ───────────────────────────────────────────────────────────────
  const insertAgent = prep(`
      INSERT OR REPLACE INTO claw_agent
        (id, created_at, updated_at, title, role_name, is_system, enable, status, description, avatar, config, param, project_id, agent_type, external_config)
      VALUES
        ($id, $createdAt, $createdAt, $title, $roleName, 0, 1, $status, $description, $avatar, $config, $param, $projectId, $agentType, $externalConfig)
    `)
  for (const w of agents) {
    insertAgent.run({
      id: w.id,
      createdAt: w.createdAt,
      title: w.title,
      roleName: w.roleName,
      status: w.workStatus === 'working' ? 'working' : 'idle',
      description: w.description ?? null,
      avatar: w.avatar ?? null,
      config: (w as any).config ? JSON.stringify((w as any).config) : null,
      param: (w as any).param ? JSON.stringify((w as any).param) : null,
      projectId: (w as any).projectId ?? null,
      agentType: (w as any).agentType ?? 'builtin',
      externalConfig: (w as any).externalConfig
        ? JSON.stringify((w as any).externalConfig)
        : null,
    })
  }

  // ── Workflows ───────────────────────────────────────────────────────────
  const insertWorkflow = prep(`
      INSERT OR REPLACE INTO claw_workflow
        (id, created_at, updated_at, tenant_id, user_id, name, title, description,
         source, kind, readonly, callable, continuation_only, input_schema,
         output_schema, agent_ids, enable, data)
      VALUES
        ($id, $createdAt, $createdAt, 1, 1, $name, $title, $description,
         'user', 'userWorkflow', 0, 1, 0, $inputSchema,
         '[]', $agentIds, $enable, $data)
    `)
  const insertWorkflowSetting = prep(`
      INSERT OR REPLACE INTO claw_agent_workflow_setting
        (tenant_id, user_id, agent_id, workflow_name, enable, preset_inputs, locked_inputs)
      VALUES
        (1, 1, $agentId, $workflowName, $enable, '{}', '[]')
    `)
  for (const workflow of workflows) {
    const enable = 1
    const workflowName = 'name' in workflow ? workflow.name : workflow.title
    insertWorkflow.run({
      id: workflow.id,
      createdAt: new Date().toISOString(),
      name: workflowName,
      title: workflow.title,
      description: workflow.description,
      inputSchema: '[]',
      agentIds: JSON.stringify(workflow.agentIds),
      enable,
      data: JSON.stringify(workflow.data),
    })
    for (const agentId of workflow.agentIds) {
      insertWorkflowSetting.run({
        agentId,
        workflowName,
        enable,
      })
    }
    workflowCount++
  }

  // ── WorkspaceHosts ─────────────────────────────────────────────
  const insertWorkspaceHost = prep(`
      INSERT OR REPLACE INTO claw_workspace_host
        (id, created_at, updated_at, name, title, token, status, active_at)
      VALUES
        ($id, $createdAt, $updatedAt, $name, $title, $token, $status, $activeAt)
    `)
  for (const c of workspaceHosts) {
    insertWorkspaceHost.run({
      id: c.id,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
      name: c.name,
      title: c.title,
      token: c.token,
      status: c.status,
      activeAt: c.active_at ?? null,
    })
  }

  // ── Cron Tasks ────────────────────────────────────────────────────────────
  const insertCron = prep(`
      INSERT OR REPLACE INTO claw_cron
        (id, created_at, updated_at, title, cron, enable, agent_id, description,
         prompt, last_run_at, next_run_at, last_status, run_once, should_run, success_notify)
      VALUES
        ($id, $createdAt, $createdAt, $title, $cron, $enable, $agentId, $description,
         '', $lastRunAt, $nextRunAt, $lastStatus, 0, 0, $successNotify)
    `)
  for (const t of cronTasks) {
    const agentId = agentMockIdToNumeric(t.agentId as string | null)
    if (agentId === null) {
      // claw_cron.agent_id NOT NULL，跳过没有 agentId 的任务
      continue
    }
    insertCron.run({
      id: t.id,
      createdAt: t.createdAt,
      title: t.name,
      cron: t.cron,
      enable: t.status === 'enabled' ? 1 : 0,
      agentId,
      description: t.description ?? null,
      lastRunAt: t.lastRun ?? null,
      nextRunAt: t.nextRun ?? null,
      lastStatus: null,
      successNotify: (t as any).successNotify ? 1 : 0,
    })
    cronCount++
  }

  // ── Cron Logs ─────────────────────────────────────────────────────────────
  const insertCronLog = prep(`
      INSERT OR REPLACE INTO claw_cron_log
        (id, created_at, updated_at, agent_id, cron_id, title, start_at, end_at, status, status_remark)
      VALUES
        ($id, $createdAt, $updatedAt, $agentId, $cronId, $title, $startAt, $endAt, $status, $statusRemark)
    `)
  const seededCronIds = new Set(
    cronTasks
      .filter((t) => agentMockIdToNumeric(t.agentId as string | null) !== null)
      .map((t) => t.id)
  )
  for (const [cronIdStr, logs] of Object.entries(cronLogs)) {
    const cronId = Number(cronIdStr)
    if (!seededCronIds.has(cronId)) continue // 跳过未插入的 cron 任务的日志
    const cron = cronTasks.find((t) => t.id === cronId)
    const agentId = cron
      ? agentMockIdToNumeric(cron.agentId as string | null)
      : null
    for (const log of logs) {
      insertCronLog.run({
        id: log.id,
        createdAt: log.time,
        updatedAt: log.time,
        agentId: agentId ?? null,
        cronId,
        title: cron?.name ?? '定时任务',
        startAt: log.time,
        endAt: log.time,
        status: log.success ? 'success' : 'error',
        statusRemark: log.message ?? null,
      })
      cronLogCount++
    }
  }

  // ── Claw Tasks ────────────────────────────────────────────────────────────
  // agentId (1-based after offset) → projectId mapping
  const agentProjectMap: Record<number, number> = {
    2: 1, // 李白 → project 1
    3: 2, // 鲁班 → project 2
    4: 3, // 鬼谷子 → project 3
    5: 1, // 上官婉儿 → project 1
  }
  const insertTask = prep(`
      INSERT OR REPLACE INTO claw_task
        (id, created_at, updated_at, agent_id, start_at, end_at, status, status_remark, title, description, processing, source, parent_id, root_id, needs, project_id)
      VALUES
        ($id, $createdAt, $updatedAt, $agentId, $startAt, $endAt, $status, $statusRemark, $title, $description, $processing, $source, $parentId, $rootId, $needs, $projectId)
    `)
  for (const t of clawTasks) {
    const mappedAgentId = t.agentId != null ? t.agentId + 1 : null
    insertTask.run({
      id: t.id,
      createdAt: t.createdAt,
      updatedAt: t.createdAt,
      agentId: mappedAgentId,
      startAt: t.startAt ?? null,
      endAt: t.endAt ?? null,
      status: mapClawTaskStatus(t.status),
      statusRemark: t.statusRemark || null,
      title: t.title,
      description: t.description ?? null,
      processing: t.processing || null,
      source: (t as any).source ?? 'manual',
      parentId: (t as any).parentId ?? 0,
      rootId: (t as any).rootId ?? 0,
      needs: JSON.stringify((t as any).needs ?? []),
      projectId:
        (t as any).projectId ??
        (mappedAgentId != null
          ? (agentProjectMap[mappedAgentId] ?? null)
          : null),
    })
  }

  // ── Claw Sub-Tasks (previously task_jobs) ────────────────────────────────
  // 子任务使用 claw_task 表存储，parent_id 指向父任务
  const SUBTASK_ID_OFFSET = 1000 // 避免与顶级任务 id 冲突
  const insertSubTask = prep(`
      INSERT OR REPLACE INTO claw_task
        (id, created_at, updated_at, tenant_id, user_id, agent_id, status, status_remark, title, description, parent_id, source)
      VALUES
        ($id, $createdAt, $createdAt, 1, 1, $agentId, $status, $statusRemark, $title, $description, $parentId, 'manual')
    `)
  for (const a of taskJobs) {
    const parentId = a.taskId > 0 ? a.taskId : null
    const mappedStatus =
      a.status === 'done'
        ? 'success'
        : a.status === 'pending'
          ? 'draft'
          : a.status === 'canceled'
            ? 'failed'
            : a.status
    insertSubTask.run({
      id: SUBTASK_ID_OFFSET + a.id,
      createdAt: a.createdAt,
      agentId: a.agentId + 1,
      status: mappedStatus,
      statusRemark: a.output ?? null,
      title: a.input ?? '',
      description: a.input ?? null,
      parentId,
    })
  }

  // ── Projects + Events + Revenue ───────────────────────────────────────
  const insertProject = prep(`
      INSERT OR REPLACE INTO claw_project
        (id, created_at, updated_at, title, description, status, color, logo, start_at, due_at)
      VALUES
        ($id, $createdAt, $createdAt, $title, $description, $status, $color, $logo, $startAt, $dueAt)
    `)
  const insertEvent = prep(`
      INSERT OR REPLACE INTO claw_event
        (id, created_at, updated_at, project_id, biz, title, description, day, type)
      VALUES
        ($id, $createdAt, $createdAt, $projectId, $biz, $title, $description, $day, $type)
    `)
  for (const p of projects) {
    insertProject.run({
      id: p.id,
      createdAt: p.createdAt,
      title: p.title,
      description: p.description ?? null,
      status: p.status,
      color: p.color ?? '#6366f1',
      logo: (p as any).logo || null,
      startAt: p.startAt ?? null,
      dueAt: p.dueAt ?? null,
    })
    for (const m of p.events ?? []) {
      insertEvent.run({
        id: m.id,
        createdAt: m.createdAt,
        projectId: m.projectId,
        biz: (m as any).biz?.trim() || null,
        title: m.title,
        description: m.description ?? null,
        day: m.day ?? null,
        type: (m as any).type || null,
      })
      eventCount++
    }
  }

  // ── Project Backlogs (Backlog) ────────────────────────────────────────────────
  const insertTodo = prep(`
      INSERT OR REPLACE INTO claw_backlog
        (id, created_at, updated_at, project_id, title, status, priority, type, due_at, source, reason, active_at, done_at)
      VALUES
        ($id, $createdAt, $createdAt, $projectId, $title, $status, $priority, $type, $dueAt, $source, $reason, $activeAt, $doneAt)
    `)
  for (const todo of projectTodos) {
    insertTodo.run({
      id: todo.id,
      createdAt: todo.createdAt,
      projectId: todo.projectId,
      title: todo.title,
      status: todo.status,
      priority: (todo as any).priority ?? 'medium',
      type: todo.type ?? null,
      dueAt: (todo as any).dueAt ?? null,
      source: (todo as any).source ?? null,
      reason: (todo as any).reason ?? null,
      activeAt: (todo as any).activeAt ?? null,
      doneAt: (todo as any).doneAt ?? null,
    })
  }

  // ── Project Notes ─────────────────────────────────────────────────────────
  const insertNote = prep(`
      INSERT OR REPLACE INTO claw_note
        (id, created_at, updated_at, project_id, biz, type, title, content)
      VALUES
        ($id, $createdAt, $createdAt, $projectId, $biz, $type, $title, $content)
    `)
  for (const note of notes) {
    insertNote.run({
      id: note.id,
      createdAt: note.createdAt,
      projectId: note.projectId,
      biz: (note as any).biz?.trim() || null,
      type: note.type ?? null,
      title: note.title,
      content: note.content ?? null,
    })
  }

  // ── Project Wikis ─────────────────────────────────────────────────────────
  const insertWiki = prep(`
      INSERT OR REPLACE INTO claw_wiki
        (id, created_at, updated_at, project_id, user_id, biz, status, title, content, source_url)
      VALUES
        ($id, $createdAt, $createdAt, $projectId, 1, $biz, 'success', $title, $content, $sourceUrl)
    `)
  for (const wiki of wikis) {
    insertWiki.run({
      id: wiki.id,
      createdAt: wiki.createdAt,
      projectId: wiki.projectId,
      biz: (wiki as any).biz?.trim() || null,
      title: wiki.title,
      content: wiki.content ?? null,
      sourceUrl: wiki.sourceUrl ?? null,
    })
  }

  // ── Model Logs ────────────────────────────────────────────────────────────
  const modelDurations: Record<string, number> = {
    'gpt-4o': 3180,
    'claude-3-5-sonnet-20241022': 2740,
    'gpt-4o-mini': 980,
    'deepseek-chat': 1680,
  }
  const insertModelLog = prep(`
      INSERT INTO model_log
        (created_at, updated_at, user_id, provider, model, message_count,
         prompt_tokens, completion_tokens, total_tokens, duration_ms, status,
         request_body, response_body)
      VALUES
        ($createdAt, $createdAt, 1, $provider, $model, 1,
         $promptTokens, $completionTokens, $totalTokens, $durationMs, 'success',
         $requestBody, $responseBody)
    `)
  for (const stat of dailyStats) {
    const sampleRequest = JSON.stringify({
      model: stat.model,
      messages: [
        { role: 'system', content: 'You are a helpful assistant.' },
        { role: 'user', content: 'Please help me with my task.' },
      ],
      temperature: 0.7,
    })
    const sampleResponse = JSON.stringify({
      content: 'Sure, I can help you with that. Here is my response.',
      usage: {
        input_tokens: stat.total_prompt_tokens,
        output_tokens: stat.total_completion_tokens,
      },
    })
    insertModelLog.run({
      createdAt: `${stat.date} 12:00:00`,
      provider: stat.provider,
      model: stat.model,
      promptTokens: stat.total_prompt_tokens,
      completionTokens: stat.total_completion_tokens,
      totalTokens: stat.total_tokens,
      durationMs: modelDurations[stat.model] ?? 2000,
      requestBody: sampleRequest,
      responseBody: sampleResponse,
    })
    modelLogCount++
  }

  // ── Project Metric ───────────────────────────────────────────────────────
  const insertMetricDef = prep(`
      INSERT OR REPLACE INTO claw_metric
        (id, created_at, updated_at, project_id, name, title, sort)
      VALUES
        ($id, $createdAt, $createdAt, $projectId, $name, $title, $sort)
    `)
  for (const m of metricDefs) {
    insertMetricDef.run({
      id: m.id,
      createdAt: m.createdAt,
      projectId: m.projectId,
      name: m.name,
      title: m.title,
      sort: m.sort,
    })
  }

  const insertMetricItem = prep(`
      INSERT OR REPLACE INTO claw_metric_item
        (id, created_at, updated_at, project_id, day, name, value)
      VALUES
        ($id, $createdAt, $updatedAt, $projectId, $day, $name, $value)
    `)
  for (const item of metricItems) {
    insertMetricItem.run({
      id: item.id,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      projectId: item.projectId,
      day: item.day,
      name: item.name,
      value: item.value,
    })
  }

  // ── 我的信息（User Memory）────────────────────────────────────────────────
  const existingUser = await getUser(1, 1)
  if (!existingUser) {
    await setUser(1, 1, '我是老板，希望通过开发软件让大家共享AI的生产力红利。')
  }

  const chatDemo = createAgentChatDemoData(prep)
  chatSessionCount += chatDemo.sessions
  chatMessageCount += chatDemo.messages

  return {
    agents: agents.length,
    channels: channels.length,
    mcps: mcps.length,
    workspaceHosts: workspaceHosts.length,
    cronTasks: cronCount,
    cronLogs: cronLogCount,
    clawTasks: clawTasks.length,
    clawSubTasks: taskJobs.length,
    projects: projects.length,
    events: eventCount,
    todos: projectTodos.length,
    notes: notes.length,
    wikis: wikis.length,
    modelLogs: modelLogCount,
    metric: metricDefs.length,
    metricItems: metricItems.length,
    workflows: workflowCount,
    chatSessions: chatSessionCount,
    chatMessages: chatMessageCount,
  }
}

/**
 * 当 SEED_DATA_INIT=1 且没有非 supervisor agent 时，自动写入 demo 数据。
 * 供 migrate.ts 和 kernel/main.ts 统一调用，与其他模块的 autoXxxSeedIfNeeded 保持一致。
 */
export async function autoClawSeedIfNeeded(): Promise<void> {
  if (process.env.NODE_ENV !== 'development') return
  if (!process.env.SEED_DATA_INIT) return

  try {
    const { getSharedDb } =
      await import('../../../../backend/src/storage/sqlite.js')
    const db = getSharedDb()
    const row = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='table' AND name='claw_agent'`
      )
      .get()
    const nonSupervisorCount = row
      ? (
          db
            .prepare(
              `SELECT COUNT(*) as c FROM claw_agent WHERE role_name != 'supervisor'`
            )
            .get() as { c: number }
        ).c
      : 0

    if (nonSupervisorCount > 0) return

    await createClawDemoData()
  } catch (err) {
    // seed 失败不阻断启动
    console.warn('[claw-seed] autoClawSeedIfNeeded failed:', err)
  }
}
