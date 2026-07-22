/**
 * Workspace host management tools.
 *
 * Workspace host tools expose workspaceHost capabilities to agents:
 *
 *   workspace_host_list        — list all workspace hosts with id, name, title, status and available AI executors
 *   workspace_host_execute     — dispatch an AI executor task to a specific workspace host and wait for result
 *   workspace_host_system_info — get system information from a workspace host
 *   workspace_host_shell       — execute a shell command on a workspace host
 *   workspace_host_file_read   — read a file from a workspace host
 *   workspace_host_file_stat   — get file or directory metadata from a workspace host
 *   workspace_host_dir_list    — list directory entries from a workspace host
 *   workspace_host_file_write  — write a file to a workspace host
 *   workspace_host_grep        — search files on a workspace host
 */

import { generateId } from '../../../backend/src/utils/utils.js'
import { safeJsonParse } from '../../../backend/src/utils/json.js'
import { getClawWorkspaceHostWs } from '../index.js'
import { eventBus } from '../event/eventBus.js'
import { localWorkspaceHostController } from '../workspaceHost/localController.js'
import { clawDb } from '../storage/store/index.js'
import type {
  AiExecutorInfo,
  WorkspaceHostRow,
} from '../storage/store/types.js'
import {
  LOCAL_WORKSPACE_HOST_ID,
  resolveWorkspaceHostControllerById,
  resolveWorkspaceHostController,
} from '../workspaceHost/controller.js'
import {
  appendLogLine,
  createExecuteLog,
  finishExecuteLog,
} from '../storage/store/workspaceHostExecuteLogWrite.js'
import {
  type ToolContext,
  type ToolDefinition,
  type ToolResult,
} from '../types/index.js'
import {
  buildWorkspaceResourceKey,
  runWithWorkflowResourceLimit,
} from '../kernel/workflowResourceLimiter.js'

/** 将可能含换行的字符串序列化为单行日志（JSON 转义，避免打断日志行） */
function logSnippet(s: string | undefined | null, maxLen?: number): string {
  const t = s ?? ''
  return JSON.stringify(maxLen !== undefined ? t.slice(0, maxLen) : t)
}

function progressTypeFromAcpKind(
  kind?: string
): 'fileRead' | 'fileWrite' | 'command' | 'other' {
  if (kind === 'read') return 'fileRead'
  if (kind === 'edit') return 'fileWrite'
  if (kind === 'run') return 'command'
  return 'other'
}

function acpToolOperationFromRaw(raw: string): {
  type: 'start' | 'end'
  progressType: 'fileRead' | 'fileWrite' | 'command' | 'other'
  baseTitle: string
  content: string
  success?: boolean
} | null {
  const packet = safeJsonParse(raw, null, 'workspaceHost.acpJsonRpc') as {
    message?: Record<string, any>
  } | null
  const message = packet?.message
  if (!message || message['jsonrpc'] !== '2.0') return null
  if (message['method'] !== 'session/update') return null
  const params = message['params'] as Record<string, any> | undefined
  const update = params?.['update'] as Record<string, any> | undefined
  if (
    !update ||
    (update['sessionUpdate'] !== 'tool_call' &&
      update['sessionUpdate'] !== 'tool_call_update')
  ) {
    return null
  }

  const status = String(update['status'] ?? '')
  const type =
    status === 'pending' || status === 'in_progress'
      ? 'start'
      : status === 'completed' || status === 'failed'
        ? 'end'
        : null
  if (!type) return null

  const kind = typeof update['kind'] === 'string' ? update['kind'] : undefined
  const progressType = progressTypeFromAcpKind(kind)
  const rawInput =
    update['rawInput'] && typeof update['rawInput'] === 'object'
      ? (update['rawInput'] as Record<string, unknown>)
      : {}
  const locations = Array.isArray(update['locations'])
    ? (update['locations'] as Array<{ path?: string }>)
    : []
  const pathValue =
    locations[0]?.path ??
    (typeof rawInput['path'] === 'string' ? rawInput['path'] : undefined) ??
    (typeof rawInput['filePath'] === 'string'
      ? rawInput['filePath']
      : undefined)
  const command =
    typeof rawInput['command'] === 'string' ? rawInput['command'] : undefined
  const content =
    command ||
    pathValue ||
    (typeof update['title'] === 'string' ? update['title'] : '') ||
    String(kind ?? 'tool')
  const baseTitle =
    progressType === 'fileRead'
      ? '读取文件'
      : progressType === 'fileWrite'
        ? '写入文件'
        : progressType === 'command'
          ? '执行命令'
          : '其他操作'

  return {
    type,
    progressType,
    baseTitle,
    content,
    success: type === 'end' ? status === 'completed' : undefined,
  }
}

type WorkspaceHostShellExecResult = {
  success: boolean
  output: string
  exitCode: number
  error?: string
}

type WorkspaceHostRefArgs = {
  workspace_host_id?: number
  workspace_host_name?: string
}

async function runWithWorkspacePathLock<T>(
  workspaceHostId: number,
  cwd: string,
  fn: () => Promise<T>
): Promise<T> {
  return runWithWorkflowResourceLimit(
    buildWorkspaceResourceKey({ workspaceHostId, workdir: cwd }),
    fn
  )
}

async function resolveWorkspaceHost(
  args: WorkspaceHostRefArgs,
  context: ToolContext
) {
  const { tenantId, userId } = context.agentContext
  if (args.workspace_host_id !== undefined && args.workspace_host_id !== null) {
    return resolveWorkspaceHostControllerById(
      tenantId,
      userId,
      Number(args.workspace_host_id)
    )
  }
  return resolveWorkspaceHostController(
    tenantId,
    userId,
    args.workspace_host_name ?? String(LOCAL_WORKSPACE_HOST_ID)
  )
}

async function executeWorkspaceHostShellCommand(
  workspaceHostRef: WorkspaceHostRefArgs,
  command: string,
  context: ToolContext,
  options?: {
    cwd?: string
    timeout_seconds?: number
    maxOutputChars?: number
  }
): Promise<WorkspaceHostShellExecResult> {
  const { cwd, timeout_seconds, maxOutputChars } = options ?? {}

  const resolved = await resolveWorkspaceHost(workspaceHostRef, context)
  if (resolved.error) {
    return {
      success: false,
      output: '',
      exitCode: 1,
      error: resolved.error,
    }
  }

  const result = await resolved.controller.executeShell(
    command,
    cwd,
    (timeout_seconds ?? 60) * 1_000
  )
  if (result.error && result.output === undefined) {
    return {
      success: false,
      output: '',
      exitCode: result.exitCode ?? 1,
      error: result.error,
    }
  }

  const rawOutput = result.output ?? ''
  const output =
    maxOutputChars !== undefined && rawOutput.length > maxOutputChars
      ? rawOutput.slice(0, maxOutputChars) +
        `\n... (truncated, ${rawOutput.length} chars total)`
      : rawOutput
  const exitCode = result.exitCode ?? 0
  return {
    success: exitCode === 0,
    output,
    exitCode,
    ...(exitCode !== 0 ? { error: `exit code: ${exitCode}` } : {}),
  }
}

function nodeEvalCommand(source: string): string {
  return `node -e ${JSON.stringify(source)}`
}

async function collectGitRepos(
  cwd: string,
  workspaceHostRef: WorkspaceHostRefArgs,
  context: ToolContext
): Promise<Array<{ repoKey: string; repoPath: string }>> {
  const repoCmd = nodeEvalCommand(
    `const fs=require('fs');const path=require('path');const root=${JSON.stringify(cwd)};const out=[];try{if(fs.existsSync(path.join(root,'.git')))out.push(['<codespace>',root]);for(const e of fs.readdirSync(root,{withFileTypes:true})){if(e.isDirectory()){const p=path.join(root,e.name);if(fs.existsSync(path.join(p,'.git')))out.push([e.name,p]);}}}catch{}process.stdout.write(out.map(x=>x.join('\\t')).join('\\n'));`
  )
  const result = await executeWorkspaceHostShellCommand(
    workspaceHostRef,
    repoCmd,
    context,
    {
      cwd,
      timeout_seconds: 30,
    }
  )
  if (!result.success || !result.output.trim()) return []

  return result.output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [repoKey, repoPath] = line.split('\t')
      return repoKey && repoPath ? { repoKey, repoPath } : null
    })
    .filter((entry): entry is { repoKey: string; repoPath: string } =>
      Boolean(entry)
    )
}

// ─── workspace_host_list ───────────────────────────────────────────────────────────

async function workspaceHostList(
  args: { status?: string },
  context: ToolContext
): Promise<ToolResult> {
  const { userId, tenantId } = context.agentContext
  const dbWorkspaceHosts = clawDb.findAllWorkspaceHosts(tenantId, userId)

  // 本机工作主机始终排第一
  const localRow = await localWorkspaceHostController.getWorkspaceHostRow(
    tenantId,
    userId
  )
  const allWorkspaceHosts: WorkspaceHostRow[] = [localRow, ...dbWorkspaceHosts]

  const filtered = args.status
    ? allWorkspaceHosts.filter((c) => c.status === args.status)
    : allWorkspaceHosts

  if (filtered.length === 0) {
    const hint = args.status
      ? `No ${args.status} workspace hosts found.`
      : 'No workspace hosts configured yet.'
    return { success: true, output: hint }
  }

  const cell = (v: string) => v.replace(/\|/g, '\\|').replace(/\n/g, ' ') || '-'
  const header = '| id | title | status | active_at | aiExecutors |'
  const sep = '|---|---|---|---|---|'
  const rows = filtered.map((c) => {
    const statusIcon = c.status === 'online' ? '🟢' : '🔴'
    const activeAt =
      c.id === LOCAL_WORKSPACE_HOST_ID
        ? '本机'
        : c.active_at
          ? new Date(c.active_at).toLocaleString()
          : '-'
    let aiExecutorStr = '(not synced)'
    if (c.ai_executors) {
      const aiExecutors: AiExecutorInfo[] = safeJsonParse(
        c.ai_executors,
        [],
        'workspaceHost.aiExecutors'
      )
      aiExecutorStr =
        aiExecutors.length > 0
          ? aiExecutors
              .filter((e) => e.enable !== false)
              .map((e) => {
                const models = (e.models ?? [])
                  .filter((model) => model.enable !== false)
                  .map((model) => model.name)
                  .join('/')
                return `${e.name}(${e.title}${models ? `; models=${models}` : ''})`
              })
              .join(', ') || '(all disabled)'
          : '(none)'
    }
    return `| ${c.id} | ${cell(c.title)} | ${statusIcon} | ${activeAt} | ${cell(aiExecutorStr)} |`
  })

  return {
    success: true,
    output: [
      `Found ${filtered.length} workspace host(s):`,
      '',
      header,
      sep,
      ...rows,
    ].join('\n'),
  }
}

// ─── workspace_host_execute ───────────────────────────────────────────────────────

async function workspaceHostExecute(
  args: {
    workspace_host_id?: number
    workspace_host_name?: string
    ai_executor_name: string
    model?: string
    prompt: string
    session_id?: string
    cwd: string
    timeout_seconds?: number
  },
  context: ToolContext
): Promise<ToolResult> {
  const {
    workspace_host_id,
    workspace_host_name,
    ai_executor_name,
    model,
    prompt,
    session_id,
    cwd,
    timeout_seconds,
  } = args

  context.agentContext.logger.debug(
    `workspace_host_execute called: aiExecutor=${ai_executor_name} model=${model ?? '(unset)'} workspace_host_id=${workspace_host_id ?? '(unset)'} workspace_host_name=${workspace_host_name ?? '(unset)'} cwd=${cwd} prompt_len=${(prompt ?? '').length} prompt_preview=${logSnippet(prompt, 120)}`
  )

  // 校验 cwd 非空
  if (!cwd || !cwd.trim()) {
    return {
      success: false,
      output: '',
      error:
        'cwd (working directory) must not be empty. Please provide the absolute path to the project directory.',
    }
  }

  // 校验 prompt 非空
  if (!prompt || !prompt.trim()) {
    return {
      success: false,
      output: '',
      error:
        'prompt must not be empty. Please provide a task description or message for the aiExecutor.',
    }
  }

  const workspaceHostRef = { workspace_host_id, workspace_host_name }
  const resolved = await resolveWorkspaceHost(workspaceHostRef, context)
  if (resolved.error) {
    return { success: false, output: '', error: resolved.error }
  }
  const workspaceHost = resolved.row
  const controller = resolved.controller

  return runWithWorkspacePathLock(workspaceHost.id, cwd, async () => {
    context.agentContext.logger.debug(
      `workspace_host_execute acquired path lock: workspaceHost=${workspaceHost.id} cwd=${cwd}`
    )

    // 扫描 workdir 的 git 仓库并注入 prompt 头部
    const repoEntries = await collectGitRepos(cwd, workspaceHostRef, context)
    const repoLines = repoEntries.map(
      (repo) =>
        `- ${repo.repoKey === '<codespace>' ? '(root)' : repo.repoKey}: ${repo.repoPath}`
    )

    // 如果当前处于任务上下文，将任务 title 和 description 拼接到 prompt 前面
    let fullPrompt = prompt
    if (repoLines.length > 0) {
      const repoBlock = [
        '## Workdir Git Repositories',
        'Work inside the appropriate repository below based on the task.',
        'Do NOT write files directly to the workdir root unless no subdirectory repo matches.',
        ...repoLines,
        '---',
      ].join('\n')
      fullPrompt = repoBlock + '\n' + fullPrompt
    }

    if (context.agentContext.taskId) {
      const taskRow = clawDb.findTaskById(context.agentContext.taskId)
      if (taskRow) {
        const headerLines: string[] = [`任务：${taskRow.title}`]
        if (taskRow.description)
          headerLines.push(`描述：${taskRow.description}`)
        headerLines.push('---')
        fullPrompt = headerLines.join('\n') + '\n' + fullPrompt
      }
    }

    const platform = workspaceHost.os_platform || 'unknown'
    const arch = workspaceHost.os_arch || 'unknown'
    const osRelease = workspaceHost.os_release || 'unknown'
    fullPrompt = [
      `## Workspace Host`,
      `Target workspace host: ${workspaceHost.id} (${workspaceHost.title})`,
      `Operating system: ${platform}, architecture: ${arch}, release: ${osRelease}`,
      'When you generate shell commands for this workspace host, adapt them to that operating system.',
      'Prefer code plus one-line shell invocation for complex logic, and avoid POSIX-only shell syntax unless the target platform is Unix-like.',
      '---',
      fullPrompt,
    ].join('\n')

    // 检查 AI 执行器是否存在且已启用
    let aiExecutors: AiExecutorInfo[] = []
    if (workspaceHost.ai_executors) {
      aiExecutors = safeJsonParse(
        workspaceHost.ai_executors,
        [],
        'workspaceHost.aiExecutors'
      )
    }
    const aiExecutor = aiExecutors.find((e) => e.name === ai_executor_name)
    if (!aiExecutor) {
      const available = aiExecutors.map((e) => e.name).join(', ') || '(none)'
      return {
        success: false,
        output: '',
        error: `AiExecutor "${ai_executor_name}" not found on workspaceHost "${workspaceHost.title}". Available: ${available}`,
      }
    }
    if (aiExecutor.enable === false) {
      return {
        success: false,
        output: '',
        error: `AiExecutor "${ai_executor_name}" is disabled on workspaceHost "${workspaceHost.title}".`,
      }
    }
    const selectedModel = model?.trim() || 'default'
    const models =
      aiExecutor.models && aiExecutor.models.length > 0
        ? aiExecutor.models
        : [{ name: 'default', title: 'default', enable: true }]

    // "default" is a sentinel value meaning "use system-configured default model".
    // If the model list contains it, treat the executor as unrestricted and accept
    // any model the agent chooses (the actual model will be resolved downstream).
    const isUnrestricted = models.some((m) => m.name === 'default')

    if (!isUnrestricted) {
      const modelInfo = models.find((item) => item.name === selectedModel)
      if (!modelInfo) {
        const available =
          models
            .filter((item) => item.enable !== false)
            .map((item) => item.name)
            .join(', ') || '(none)'
        return {
          success: false,
          output: '',
          error: `Model "${selectedModel}" not found for AiExecutor "${ai_executor_name}" on workspaceHost "${workspaceHost.title}". Available: ${available}`,
        }
      }
      if (modelInfo.enable === false) {
        return {
          success: false,
          output: '',
          error: `Model "${selectedModel}" is disabled for AiExecutor "${ai_executor_name}" on workspaceHost "${workspaceHost.title}".`,
        }
      }
    }

    const sessionId = `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
    const timeoutMs = (timeout_seconds ?? 3600 * 10) * 1_000
    const remoteExecuteLog =
      workspaceHost.id === LOCAL_WORKSPACE_HOST_ID
        ? undefined
        : createExecuteLog({
            tenantId: context.agentContext.tenantId,
            userId: context.agentContext.userId,
            workspaceHostId: workspaceHost.id,
            workspaceHostName: workspaceHost.name,
            workspaceHostTitle: workspaceHost.title,
            aiExecutorName: aiExecutor.name,
            aiExecutorTitle: aiExecutor.title,
            model: selectedModel,
            cwd,
            sessionId,
            promptLen: fullPrompt.length,
          })
    const remoteExecuteStartedAt = Date.now()

    // 下发任务
    context.agentContext.logger.debug(
      `Dispatching aiExecutor task: sessionId=${sessionId} aiExecutor=${ai_executor_name} model=${selectedModel} workspaceHost=${workspaceHost.title} cwd=${cwd ?? '(unset)'} prompt=${logSnippet(fullPrompt, 200)}`
    )
    const sent = await controller.sendExecute(sessionId, {
      name: ai_executor_name,
      prompt: fullPrompt,
      model: selectedModel,
      sessionContinueId: session_id,
      cwd,
      tenantId: context.agentContext.tenantId,
      userId: context.agentContext.userId,
      agentLogger: context.agentContext.logger,
    })
    if (!sent) {
      if (remoteExecuteLog) {
        finishExecuteLog(remoteExecuteLog.id, {
          status: 'fail',
          resultMsg: 'Failed to dispatch executor task',
          durationMs: Date.now() - remoteExecuteStartedAt,
          finishedAt: new Date().toISOString(),
        })
      }
      return {
        success: false,
        output: '',
        error: `Failed to send task to workspaceHost "${workspaceHost.title}" (id=${workspaceHost.id}). Socket may have disconnected.`,
      }
    }

    // 累积 prompt / message 内容，合并到最终输出
    let promptContent = ''
    let messageContent = ''

    // ── 执行过程步骤追踪（推送到 UI 的 steps 字段）──────────────────────────
    const agentId = context.agentContext.agentId
    const chatId = context.agentContext.taskId ?? 0
    const toolCallId = context.toolCallId ?? ''
    type StepItem = {
      id: string
      title: string
      status: 'running' | 'success' | 'error'
      content: string
    }
    const steps: StepItem[] = []
    const operationSteps = new Map<
      string,
      StepItem & { baseTitle: string; lastContent: string }
    >()
    let operationLogSeq = 0
    let thinkBuffer = ''
    const emitProgress = (step: StepItem, extraMeta?: Record<string, any>) => {
      if (!agentId) return
      const isInternal = context.meta?.source === 'workflow'
      void eventBus.emit('claw:tool:progress', {
        agentId,
        chatId,
        sessionId: context.agentContext.sessionId,
        toolName: 'workspaceHost',
        toolCallId,
        stepId: step.id,
        stepTitle: step.title,
        stepStatus: step.status,
        stepContent: step.content,
        meta: {
          ...context.meta,
          internal: isInternal || undefined,
          ...extraMeta,
        },
      })
    }
    const buildOperationStep = (
      baseTitle: string,
      status: StepItem['status'],
      content: string
    ): StepItem => ({
      id: generateId(),
      title: `${baseTitle}日志${++operationLogSeq}`,
      status,
      content,
    })
    const upsertOperationProgress = (
      type: 'fileRead' | 'fileWrite' | 'command' | 'other',
      baseTitle: string,
      status: StepItem['status'],
      content: string
    ) => {
      const key = `${type}:${baseTitle}`
      const existing = operationSteps.get(key)
      if (existing && existing.status === 'running') {
        const next = {
          ...existing,
          status,
          content: content || existing.content,
          lastContent: content || existing.lastContent,
        }
        operationSteps.set(key, next)
        const idx = steps.findIndex((item) => item.id === existing.id)
        if (idx >= 0) steps[idx] = next
        emitProgress(next)
        return
      }

      const step = {
        ...buildOperationStep(baseTitle, status, content),
        baseTitle,
        lastContent: content,
      }
      operationSteps.set(key, step)
      steps.push(step)
      emitProgress(step)
    }

    // 立即发送会话步骤，并将 sessionId 写入 stageItem.meta
    {
      const isNewSession = !session_id
      const sessionNote = isNewSession
        ? `开启会话 ID=${sessionId}`
        : `恢复会话 ID=${session_id}`
      const sessionStep: StepItem = {
        id: generateId(),
        title: sessionNote,
        status: 'success',
        content: '',
      }
      steps.push(sessionStep)
      emitProgress(sessionStep, { sessionId })
    }

    try {
      await getClawWorkspaceHostWs().waitForSession(
        sessionId,
        (event) => {
          if (remoteExecuteLog) {
            appendLogLine(remoteExecuteLog.id, {
              ts: new Date().toISOString(),
              type: 'workspace_host_event',
              event,
            })
          }
          if (event.type === 'started') {
            context.agentContext.logger.debug(
              `AiExecutor started: sessionId=${sessionId} name=${ai_executor_name}`
            )
            steps.push({
              id: generateId(),
              title: `${ai_executor_name} 已启动`,
              status: 'success',
              content: workspaceHost.title,
            })
            emitProgress(steps[steps.length - 1]!)
          } else if (event.type === 'progress') {
            if (event.progressType === 'prompt' && event.message) {
              promptContent = event.message
            } else if (event.progressType === 'think' && event.message) {
              thinkBuffer += event.message
            } else if (event.progressType === 'model' && event.message) {
              context.agentContext.logger.info(
                `[${ai_executor_name}] model: ${event.message}`
              )
              const modelStep: StepItem = {
                id: generateId(),
                title: `使用模型: ${event.message}`,
                status: 'success',
                content: event.message,
              }
              steps.push(modelStep)
              emitProgress(modelStep)
            } else if (event.progressType === 'message' && event.message) {
              messageContent += event.message
            } else if (event.progressType === 'fileRead' && event.message) {
              if (event.fileOp === 'start') {
                context.agentContext.logger.info(
                  `AiExecutor file op start: sessionId=${sessionId} title=${logSnippet(event.message)}`
                )
                upsertOperationProgress(
                  'fileRead',
                  '读取文件',
                  'running',
                  event.filePath || event.message
                )
              } else if (event.fileOp === 'end') {
                context.agentContext.logger.info(
                  `AiExecutor file op end: sessionId=${sessionId} title=${logSnippet(event.message)} success=${event.fileSuccess}`
                )
                upsertOperationProgress(
                  'fileRead',
                  '读取文件',
                  event.fileSuccess !== false ? 'success' : 'error',
                  event.filePath || event.message
                )
              }
            } else if (event.progressType === 'fileWrite' && event.message) {
              if (event.fileOp === 'start') {
                context.agentContext.logger.info(
                  `AiExecutor file op start: sessionId=${sessionId} title=${logSnippet(event.message)}`
                )
                upsertOperationProgress(
                  'fileWrite',
                  '写入文件',
                  'running',
                  event.filePath || event.message
                )
              } else if (event.fileOp === 'end') {
                context.agentContext.logger.info(
                  `AiExecutor file op end: sessionId=${sessionId} title=${logSnippet(event.message)} success=${event.fileSuccess}`
                )
                upsertOperationProgress(
                  'fileWrite',
                  '写入文件',
                  event.fileSuccess !== false ? 'success' : 'error',
                  event.filePath || event.message
                )
              }
            } else if (event.progressType === 'command' && event.message) {
              if (event.fileOp === 'start') {
                context.agentContext.logger.info(
                  `AiExecutor command start: sessionId=${sessionId} title=${logSnippet(event.message)}`
                )
                upsertOperationProgress(
                  'command',
                  '执行命令',
                  'running',
                  event.message
                )
              } else if (event.fileOp === 'end') {
                context.agentContext.logger.info(
                  `AiExecutor command end: sessionId=${sessionId} title=${logSnippet(event.message)} success=${event.fileSuccess}`
                )
                upsertOperationProgress(
                  'command',
                  '执行命令',
                  event.fileSuccess !== false ? 'success' : 'error',
                  event.message
                )
              }
            } else if (event.progressType === 'other' && event.message) {
              if (event.fileOp === 'start' || event.fileOp === 'end') {
                upsertOperationProgress(
                  'other',
                  '其他操作',
                  event.fileOp === 'end' && event.fileSuccess === false
                    ? 'error'
                    : event.fileOp === 'end'
                      ? 'success'
                      : 'running',
                  event.message
                )
              } else {
                messageContent += event.message
              }
            } else if (event.progressType === 'acpJsonRpc' && event.message) {
              const operation = acpToolOperationFromRaw(event.message)
              if (operation) {
                upsertOperationProgress(
                  operation.progressType,
                  operation.baseTitle,
                  operation.type === 'end' && operation.success === false
                    ? 'error'
                    : operation.type === 'end'
                      ? 'success'
                      : 'running',
                  operation.content
                )
              }
              context.agentContext.logger.debug(
                `[${ai_executor_name}] acpJsonRpc: ${logSnippet(event.message, 300)}`
              )
            }
          } else if (event.type === 'success') {
            // event.message 为 aiExecutor 返回的最终消息内容
            if (event.message && !messageContent) {
              messageContent = event.message
            }
            context.agentContext.logger.info(
              `AiExecutor success: sessionId=${sessionId} name=${ai_executor_name}`
            )
            if (thinkBuffer) {
              context.agentContext.logger.debug(
                `[${ai_executor_name}] think: ${logSnippet(thinkBuffer, 300)}`
              )
            }
            if (messageContent) {
              context.agentContext.logger.info(
                `[${ai_executor_name}] output: ${logSnippet(messageContent, 300)}`
              )
            }
            // 将所有 running 步骤标记为成功
            for (let i = 0; i < steps.length; i++) {
              if (steps[i]!.status === 'running') {
                steps[i] = {
                  ...steps[i]!,
                  status: 'success',
                }
                emitProgress(steps[i]!)
              }
            }
          } else if (event.type === 'fail') {
            context.agentContext.logger.warn(
              `AiExecutor fail: sessionId=${sessionId} name=${ai_executor_name} message=${logSnippet(event.message ?? '')}`
            )
            // 将所有 running 步骤标记为错误
            for (let i = 0; i < steps.length; i++) {
              if (steps[i]!.status === 'running') {
                steps[i] = {
                  ...steps[i]!,
                  status: 'error',
                }
                emitProgress(steps[i]!)
              }
            }
          }
        },
        timeoutMs
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (remoteExecuteLog) {
        finishExecuteLog(remoteExecuteLog.id, {
          status: 'fail',
          resultMsg: msg.slice(0, 500),
          durationMs: Date.now() - remoteExecuteStartedAt,
          finishedAt: new Date().toISOString(),
        })
      }
      context.agentContext.logger.error(
        `AiExecutor session error: sessionId=${sessionId} error=${logSnippet(msg)}`
      )
      return {
        success: false,
        output: '',
        error: `AiExecutor "${ai_executor_name}" 超时或异常: ${msg}`,
      }
    }

    if (remoteExecuteLog) {
      finishExecuteLog(remoteExecuteLog.id, {
        status: 'success',
        resultMsg: messageContent.slice(0, 500),
        durationMs: Date.now() - remoteExecuteStartedAt,
        finishedAt: new Date().toISOString(),
      })
    }

    const outputLines: string[] = []
    outputLines.push(
      `**Session ID** (pass as \`session_id\` to resume this session): ${sessionId}`
    )
    if (promptContent) {
      outputLines.push(`**Prompt:**\n${promptContent}`)
    }
    if (messageContent) {
      outputLines.push(messageContent)
    }

    if (outputLines.length === 1) {
      outputLines.push(
        `✅ AI 执行器 "${ai_executor_name}" 在工作主机 "${workspaceHost.title}" 执行完成。`
      )
    }

    return {
      success: true,
      output: outputLines.join('\n\n'),
      meta: {
        sessionId,
        aiExecutor: ai_executor_name,
        model: selectedModel,
        prompt: fullPrompt,
      },
    }
  })
}

// ─── workspace_host_system_info ────────────────────────────────────────────────────────

async function workspaceHostSystemInfo(
  args: { workspace_host_id?: number; workspace_host_name?: string },
  context: ToolContext
): Promise<ToolResult> {
  const resolved = await resolveWorkspaceHost(args, context)
  if (resolved.error)
    return { success: false, output: '', error: resolved.error }
  const result = await resolved.controller.getSystemInfo()
  if (result.error) {
    return { success: false, output: '', error: result.error }
  }
  return { success: true, output: result.info ?? '' }
}

// ─── workspace_host_shell ───────────────────────────────────────────────────────────────

async function workspaceHostShell(
  args: {
    workspace_host_id?: number
    workspace_host_name?: string
    command: string
    cwd?: string
    timeout_seconds?: number
  },
  context: ToolContext
): Promise<ToolResult> {
  const { command, cwd, timeout_seconds } = args

  if (!command || !command.trim()) {
    return { success: false, output: '', error: 'command must not be empty.' }
  }

  const result = await executeWorkspaceHostShellCommand(
    args,
    command,
    context,
    {
      cwd,
      timeout_seconds,
      maxOutputChars: 10_000,
    }
  )
  let output = result.output
  if (!output || output.trim() === '') {
    output = 'Command executed successfully. (No output)'
  }
  return {
    success: result.success,
    output,
    ...(result.success
      ? {}
      : { error: result.error ?? `exit code: ${result.exitCode}` }),
  }
}

async function workspaceHostFileRead(
  args: {
    workspace_host_id?: number
    workspace_host_name?: string
    path: string
    startLine?: number
    endLine?: number
    maxLimits?: number
  },
  context: ToolContext
): Promise<ToolResult> {
  const { path: filePath, startLine, endLine, maxLimits } = args

  if (!filePath || !filePath.trim()) {
    return { success: false, output: '', error: 'path must not be empty.' }
  }

  const resolved = await resolveWorkspaceHost(args, context)
  if (resolved.error)
    return { success: false, output: '', error: resolved.error }
  const result = await resolved.controller.readFile(filePath, {
    startLine,
    endLine,
    maxLimits,
  })
  if (result.error) {
    return { success: false, output: '', error: result.error }
  }
  return { success: true, output: result.content ?? '' }
}

async function workspaceHostFileStat(
  args: {
    workspace_host_id?: number
    workspace_host_name?: string
    path: string
  },
  context: ToolContext
): Promise<ToolResult> {
  const { path: filePath } = args
  if (!filePath || !filePath.trim()) {
    return { success: false, output: '', error: 'path must not be empty.' }
  }

  const resolved = await resolveWorkspaceHost(args, context)
  if (resolved.error)
    return { success: false, output: '', error: resolved.error }
  const result = await resolved.controller.stat(filePath)
  if (result.error) {
    return { success: false, output: '', error: result.error }
  }
  return { success: true, output: JSON.stringify(result, null, 2) }
}

async function workspaceHostDirList(
  args: {
    workspace_host_id?: number
    workspace_host_name?: string
    path: string
    recursive?: string
    maxDepth?: number
    include?: string
    limit?: number
  },
  context: ToolContext
): Promise<ToolResult> {
  const { path: dirPath, recursive, maxDepth, include, limit } = args
  if (!dirPath || !dirPath.trim()) {
    return { success: false, output: '', error: 'path must not be empty.' }
  }

  const resolved = await resolveWorkspaceHost(args, context)
  if (resolved.error)
    return { success: false, output: '', error: resolved.error }
  const result = await resolved.controller.listDir(dirPath, {
    recursive: recursive === 'true',
    maxDepth,
    include,
    limit,
  })
  if (result.error) {
    return { success: false, output: '', error: result.error }
  }
  return { success: true, output: JSON.stringify(result, null, 2) }
}

// ─── workspace_host_file_write ──────────────────────────────────────────────────────

async function workspaceHostFileWrite(
  args: {
    workspace_host_id?: number
    workspace_host_name?: string
    path: string
    content: string
    append?: string
  },
  context: ToolContext
): Promise<ToolResult> {
  const { path: filePath, content, append } = args

  if (!filePath || !filePath.trim()) {
    return { success: false, output: '', error: 'path must not be empty.' }
  }
  if (content === undefined || content === null) {
    return { success: false, output: '', error: 'content must not be null.' }
  }

  const isAppend = append === 'true'

  const resolved = await resolveWorkspaceHost(args, context)
  if (resolved.error)
    return { success: false, output: '', error: resolved.error }
  const result = await resolved.controller.writeFile(
    filePath,
    content,
    isAppend
  )
  if (result.error) {
    return { success: false, output: '', error: result.error }
  }
  const action = isAppend ? 'appended' : 'written'
  return {
    success: true,
    output: `Successfully ${action} ${content.length} characters to ${filePath}`,
  }
}

// ─── workspace_host_grep ───────────────────────────────────────────────────────────

async function workspaceHostGrep(
  args: {
    workspace_host_id?: number
    workspace_host_name?: string
    pattern: string
    path: string
    recursive?: string
    ignoreCase?: string
    include?: string
  },
  context: ToolContext
): Promise<ToolResult> {
  const { pattern, path: searchPath, recursive, ignoreCase, include } = args

  if (!pattern || !searchPath) {
    return {
      success: false,
      output: '',
      error: 'pattern and path are required.',
    }
  }

  const resolved = await resolveWorkspaceHost(args, context)
  if (resolved.error)
    return { success: false, output: '', error: resolved.error }
  const result = await resolved.controller.grep(pattern, searchPath, {
    recursive: recursive !== 'false',
    ignoreCase: ignoreCase === 'true',
    include,
  })
  if (result.error) {
    return { success: false, output: '', error: result.error }
  }
  return { success: true, output: result.output ?? '(no matches)' }
}

// ─── Individual tool definitions ─────────────────────────────────────────────

export const workspaceHostListDefinition: ToolDefinition = {
  name: 'workspace_host_list',
  description:
    'List all workspace hosts with id, title, status and available AI executors. Use id=-1 for localhost.',
  parameters: {
    type: 'object',
    properties: {
      status: {
        type: 'string',
        description: 'Filter: online / offline / omit=all',
      },
    },
    required: [],
  },
}

export const workspaceHostExecuteDefinition: ToolDefinition = {
  name: 'workspace_host_execute',
  description:
    'Delegate ALL coding/file tasks to an AI executor. Set prompt with full requirements; set ai_executor_name to an AI executor name from workspace_host_list (e.g. opencode, claudeCode). NEVER set command here.',
  parameters: {
    type: 'object',
    properties: {
      workspace_host_name: {
        type: 'string',
        description:
          "Legacy workspace host name. Prefer workspace_host_id; '-1' = localhost.",
      },
      workspace_host_id: {
        type: 'number',
        description:
          'Workspace host id from workspace_host_list. Use -1 for localhost.',
      },
      ai_executor_name: {
        type: 'string',
        description:
          'AI executor name from workspace_host_list (e.g. opencode, claudeCode, githubCopilot). Must match an available AI executor. NEVER use bash/sh/shell here.',
      },
      model: {
        type: 'string',
        description:
          'Model name for the AI executor from workspace_host_list. Use the bound workflow model; default is default.',
      },
      prompt: {
        type: 'string',
        description:
          'Full task description for the AI executor. Include all file paths, requirements and context. Do NOT set command when using workspace_host_execute.',
      },
      session_id: {
        type: 'string',
        description: 'Session ID (opencode only); omit for new',
      },
      cwd: {
        type: 'string',
        description:
          'Absolute working directory path (the project root to run the task in)',
      },
      timeout_seconds: {
        type: 'number',
        description: 'Timeout seconds (default 300)',
      },
    },
    required: [
      'workspace_host_id',
      'ai_executor_name',
      'model',
      'prompt',
      'cwd',
    ],
  },
}

export const workspaceHostSystemInfoDefinition: ToolDefinition = {
  name: 'workspace_host_system_info',
  description:
    'Get system information (OS, CPU, memory, disk) from a workspace host.',
  parameters: {
    type: 'object',
    properties: {
      workspace_host_name: {
        type: 'string',
        description:
          "Legacy workspace host name. Prefer workspace_host_id; '-1' = localhost.",
      },
      workspace_host_id: {
        type: 'number',
        description:
          'Workspace host id from workspace_host_list. Use -1 for localhost.',
      },
    },
    required: ['workspace_host_id'],
  },
}

export const workspaceHostShellDefinition: ToolDefinition = {
  name: 'workspace_host_shell',
  description:
    'Run git and process commands on a workspace host (e.g. git status, git commit, npm install). ' +
    'The target workspace host may run Windows, macOS or Linux; generate commands compatible with that OS. ' +
    'For complex logic, prefer code plus a single-line shell invocation instead of multi-line shell scripts. ' +
    'NEVER use this tool to read files — use workspace_host_file_read instead. ' +
    'NEVER use this tool to write files — use workspace_host_file_write instead. ' +
    'NEVER use this tool to search for strings in files — use workspace_host_grep instead.',
  parameters: {
    type: 'object',
    properties: {
      workspace_host_name: {
        type: 'string',
        description:
          "Legacy workspace host name. Prefer workspace_host_id; '-1' = localhost.",
      },
      workspace_host_id: {
        type: 'number',
        description:
          'Workspace host id from workspace_host_list. Use -1 for localhost.',
      },
      command: {
        type: 'string',
        description: 'Shell command to run on the workspace host',
      },
      cwd: { type: 'string', description: 'Working directory (optional)' },
      timeout_seconds: {
        type: 'number',
        description: 'Timeout seconds (default 60)',
      },
    },
    required: ['workspace_host_id', 'command'],
  },
}

export const workspaceHostFileReadDefinition: ToolDefinition = {
  name: 'workspace_host_file_read',
  description:
    'Read a text file from a workspace host. Large files require startLine/endLine or maxLimits; use workspace_host_file_stat before reading unknown files.',
  parameters: {
    type: 'object',
    properties: {
      workspace_host_name: {
        type: 'string',
        description:
          "Legacy workspace host name. Prefer workspace_host_id; '-1' = localhost.",
      },
      workspace_host_id: {
        type: 'number',
        description:
          'Workspace host id from workspace_host_list. Use -1 for localhost.',
      },
      path: {
        type: 'string',
        description: 'Absolute file path on the workspace host',
      },
      startLine: {
        type: 'number',
        description: 'Start line number (1-based, omit to read from beginning)',
      },
      endLine: {
        type: 'number',
        description: 'End line number (1-based, omit to read to end)',
      },
      maxLimits: {
        type: 'number',
        description:
          'Max characters to return from the beginning of the file (capped at 10000). Omit only for small files.',
      },
    },
    required: ['workspace_host_id', 'path'],
  },
}

export const workspaceHostFileStatDefinition: ToolDefinition = {
  name: 'workspace_host_file_stat',
  description:
    'Get metadata for a file or directory on a workspace host without reading content. Use before reading unknown or large files.',
  parameters: {
    type: 'object',
    properties: {
      workspace_host_name: {
        type: 'string',
        description:
          "Legacy workspace host name. Prefer workspace_host_id; '-1' = localhost.",
      },
      workspace_host_id: {
        type: 'number',
        description:
          'Workspace host id from workspace_host_list. Use -1 for localhost.',
      },
      path: {
        type: 'string',
        description: 'Absolute file or directory path on the workspace host',
      },
    },
    required: ['workspace_host_id', 'path'],
  },
}

export const workspaceHostDirListDefinition: ToolDefinition = {
  name: 'workspace_host_dir_list',
  description:
    'List directory entries on a workspace host without using shell commands. Use this to inspect project structure safely.',
  parameters: {
    type: 'object',
    properties: {
      workspace_host_name: {
        type: 'string',
        description:
          "Legacy workspace host name. Prefer workspace_host_id; '-1' = localhost.",
      },
      workspace_host_id: {
        type: 'number',
        description:
          'Workspace host id from workspace_host_list. Use -1 for localhost.',
      },
      path: {
        type: 'string',
        description: 'Absolute directory path on the workspace host',
      },
      recursive: {
        type: 'string',
        description: "'true' to recurse into subdirectories (default false)",
        enum: ['true', 'false'],
      },
      maxDepth: {
        type: 'number',
        description: 'Maximum recursion depth when recursive=true (default 1)',
      },
      include: {
        type: 'string',
        description: "Glob pattern for names to include (e.g. '*.ts')",
      },
      limit: {
        type: 'number',
        description: 'Maximum entries to return (default 200, capped at 1000)',
      },
    },
    required: ['workspace_host_id', 'path'],
  },
}

export const workspaceHostFileWriteDefinition: ToolDefinition = {
  name: 'workspace_host_file_write',
  description:
    'Write or append content to a file on a workspace host. Use for configuration/text files only. For code changes use workspace_host_execute.',
  parameters: {
    type: 'object',
    properties: {
      workspace_host_name: {
        type: 'string',
        description:
          "Legacy workspace host name. Prefer workspace_host_id; '-1' = localhost.",
      },
      workspace_host_id: {
        type: 'number',
        description:
          'Workspace host id from workspace_host_list. Use -1 for localhost.',
      },
      path: {
        type: 'string',
        description: 'Absolute file path on the workspace host',
      },
      content: {
        type: 'string',
        description: 'Content to write',
      },
      append: {
        type: 'string',
        description: "'true' to append instead of overwrite",
        enum: ['true', 'false'],
      },
    },
    required: ['workspace_host_id', 'path', 'content'],
  },
}

export const workspaceHostGrepDefinition: ToolDefinition = {
  name: 'workspace_host_grep',
  description:
    'Search for a pattern in files on a workspace host. Returns file:line:content matches.',
  parameters: {
    type: 'object',
    properties: {
      workspace_host_name: {
        type: 'string',
        description:
          "Legacy workspace host name. Prefer workspace_host_id; '-1' = localhost.",
      },
      workspace_host_id: {
        type: 'number',
        description:
          'Workspace host id from workspace_host_list. Use -1 for localhost.',
      },
      pattern: {
        type: 'string',
        description: 'Search pattern (regex or literal string)',
      },
      path: {
        type: 'string',
        description: 'Absolute file or directory path to search in',
      },
      recursive: {
        type: 'string',
        description: "'true' to search recursively in directory (default true)",
        enum: ['true', 'false'],
      },
      ignoreCase: {
        type: 'string',
        description: "'true' to ignore case (default false)",
        enum: ['true', 'false'],
      },
      include: {
        type: 'string',
        description: "Glob pattern for files to include (e.g. '*.ts')",
      },
    },
    required: ['workspace_host_id', 'pattern', 'path'],
  },
}

export {
  workspaceHostList,
  workspaceHostExecute,
  workspaceHostSystemInfo,
  workspaceHostShell,
  workspaceHostFileRead,
  workspaceHostFileStat,
  workspaceHostDirList,
  workspaceHostFileWrite,
  workspaceHostGrep,
}
