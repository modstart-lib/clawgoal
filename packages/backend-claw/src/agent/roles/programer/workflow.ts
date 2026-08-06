import { eventBus } from '../../../event/eventBus.js'
import type {
  ClawgoalAPI,
  WorkflowFactory,
} from '../../../kernel/dynamicCode.js'
import type { AgentMessageContent } from '../../../storage/store/agentMessage.js'
import {
  acquireWorkflowResourceLimit,
  buildWorkspaceResourceKey,
  runWithWorkflowResourceLimit,
} from '../../../kernel/workflowResourceLimiter.js'
import { clawDb } from '../../../storage/store/index.js'
import { clawMessage } from '../../../types/index.js'
import { getProgramerParam, resolveFromStudioResolved } from './param.js'
import { buildCoderPrompt } from './prompt.js'
import { setRuntime } from './runtime.js'

function getLatestHumanText(clawgoal: ClawgoalAPI): string {
  for (let i = clawgoal.messages.length - 1; i >= 0; i--) {
    const msg = clawgoal.messages[i]
    if (msg && msg._getType() === 'human') {
      const content = typeof msg.content === 'string' ? msg.content : ''
      if (!content.startsWith('⚠️')) return content
    }
  }
  return ''
}

function emitDirBrowserMessage(
  clawgoal: ClawgoalAPI,
  input: {
    workspaceHostId: number
    workdir: string
  }
) {
  const sessionId = Number(clawgoal.agentContext.sessionId ?? 0)
  if (sessionId <= 0) return
  const url = `/claw/dirBrowser?workspaceHostId=${
    input.workspaceHostId
  }&path=${encodeURIComponent(input.workdir)}`
  const source: 'web' | 'channel' =
    (clawgoal.agentContext.channelId ?? 0) === 0 ||
    clawgoal.agentContext.source === 'web'
      ? 'web'
      : 'channel'
  const dbContent: AgentMessageContent = {
    role: 'assistant',
    text: '',
    parts: [
      {
        type: 'dirBrowser',
        workspaceHostId: input.workspaceHostId,
        path: input.workdir,
        title: 'DirBrowser',
        url,
      },
    ],
    source,
    timestamp: String(Date.now()),
  }
  eventBus.emit('claw:message:outgoing', {
    agentId: clawgoal.agent.id,
    chatId: clawgoal.agentContext.chatId ?? clawgoal.agent.id,
    content: clawMessage.text(''),
    userId: clawgoal.agentContext.userId,
    channelId: clawgoal.agentContext.channelId ?? 0,
    source,
    sessionId,
    msgId: `dirBrowser:${sessionId}:${input.workspaceHostId}:${input.workdir}`,
    dbContent,
    agentContext: clawgoal.agentContext,
  })
}

export function resolveCoderTaskText(
  workflowInputs: Record<string, unknown> | undefined,
  fallbackText: string
): string {
  const inputPrompt =
    typeof workflowInputs?.prompt === 'string'
      ? workflowInputs.prompt.trim()
      : ''
  return inputPrompt || fallbackText
}

async function withProgramerWorkspaceLimit<T>(
  clawgoal: ClawgoalAPI,
  fn: () => Promise<T>
): Promise<T> {
  const param = getProgramerParam(clawgoal)
  const { workdir, workspaceHost } = resolveFromStudioResolved(
    clawgoal.getContext('studioResolved') as string | undefined,
    param
  )
  if (!workdir) return fn()
  const resourceKey = buildWorkspaceResourceKey({
    scope: 'programer',
    workspaceHostId: workspaceHost.id,
    workdir,
  })
  const workflowLogId = Number(clawgoal.agentContext.workflowLogId ?? 0)
  if (workflowLogId > 0) {
    await ensureProgramerWorkspaceLease(workflowLogId, resourceKey)
    return fn()
  }
  return runWithWorkflowResourceLimit(resourceKey, fn)
}

const programerWorkspaceLeases = new Map<
  number,
  { resourceKey: string; release: () => void }
>()

async function ensureProgramerWorkspaceLease(
  workflowLogId: number,
  resourceKey: string
): Promise<void> {
  const existing = programerWorkspaceLeases.get(workflowLogId)
  if (existing) return
  const release = await acquireWorkflowResourceLimit(resourceKey)
  const releaseOnce = () => {
    const current = programerWorkspaceLeases.get(workflowLogId)
    if (!current) return
    programerWorkspaceLeases.delete(workflowLogId)
    eventBus.off('claw:workflow:statusChanged', onStatusChanged)
    current.release()
  }
  const onStatusChanged = (evt: {
    workflowLogId: number
    status: 'running' | 'paused' | 'success' | 'failed' | 'cancelled'
  }) => {
    if (evt.workflowLogId !== workflowLogId) return
    if (evt.status === 'running') return
    releaseOnce()
  }
  programerWorkspaceLeases.set(workflowLogId, { resourceKey, release })
  eventBus.on('claw:workflow:statusChanged', onStatusChanged)
}

export const coder: WorkflowFactory = (clawgoal) => ({
  async onEnter() {},
  async onExit() {},
  nodes: {
    coder: async () => {
      return withProgramerWorkspaceLimit(clawgoal, async () => {
        const param = getProgramerParam(clawgoal)
        const { workdir, workspaceHost, aiExecutor, model } =
          resolveFromStudioResolved(
            clawgoal.getContext('studioResolved') as string | undefined,
            param
          )
        if (!workdir) {
          await clawgoal.askUser(
            '缺少工作路径配置，请在智能体工作流设置中填写工作路径后重试。',
            {
              question: '请补充工作路径配置',
              options: ['去配置工作流'],
            }
          )
          return
        }

        const workflowInputs = clawgoal.getContext('workflowInputs') as
          | Record<string, unknown>
          | undefined
        const taskText = resolveCoderTaskText(
          workflowInputs,
          getLatestHumanText(clawgoal)
        )
        if (clawgoal.agentContext.taskId) {
          clawDb.updateTaskStatus(clawgoal.agentContext.taskId, 'running', null)
          clawDb.updateTask(clawgoal.agentContext.taskId, {
            processing: 'programer.coder',
          })
          void eventBus.emit('claw:task:updated', {
            taskId: clawgoal.agentContext.taskId,
            status: 'running',
          })
        }

        const systemPrompt = workflowInputs?.systemPrompt as string | undefined
        const prompt = buildCoderPrompt({
          systemPrompt,
          taskText,
        })
        const sessionData = clawgoal.getSessionData()
        const aiExecutorSessionId =
          typeof sessionData._aiExecutorSessionId === 'string'
            ? sessionData._aiExecutorSessionId
            : undefined

        setRuntime(clawgoal, {
          phase: 'coder',
          workdir,
          workspaceHostId: workspaceHost.id,
          aiExecutor,
          model,
          taskText,
        })

        const executeResult = await clawgoal.executeTool(
          'workspace_host_execute',
          {
            cwd: workdir,
            prompt,
            workspace_host_id: workspaceHost.id,
            ...(workspaceHost.legacyName
              ? { workspace_host_name: workspaceHost.legacyName }
              : {}),
            ai_executor_name: aiExecutor,
            model,
            ...(aiExecutorSessionId ? { session_id: aiExecutorSessionId } : {}),
          }
        )
        if (!executeResult.success) {
          throw new Error(
            `workspace_host_execute 失败：${executeResult.error ?? '未知错误'}`
          )
        }

        if (executeResult.meta) {
          clawgoal.setNodeMeta(executeResult.meta as Record<string, unknown>)
        }

        emitDirBrowserMessage(clawgoal, {
          workspaceHostId: workspaceHost.id,
          workdir,
        })
        setRuntime(clawgoal, { phase: 'done' })
        clawgoal.setOutput('代码执行完成。')
      })
    },
  },
})
