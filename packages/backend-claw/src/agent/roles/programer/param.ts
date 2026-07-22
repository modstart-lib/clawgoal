/**
 * param.ts — Parse workdir / workspaceHost / aiExecutor / model from workflow inputs & agent config.
 */
import {
  LOCAL_WORKSPACE_HOST_ID,
  resolveWorkspaceHostController,
  resolveWorkspaceHostControllerById,
} from '../../../workspaceHost/controller.js'
import type { ClawgoalAPI } from '../../../kernel/dynamicCode.js'
import type { AbstractWorkspaceHostController } from '../../../workspaceHost/controller.js'
import type { WorkspaceHostFileOps } from '../util.js'

export type WorkspaceHostRef = {
  id: number
  legacyName?: string
}

export function parseWorkspaceHostRef(value: unknown): WorkspaceHostRef {
  const raw = String(value ?? '').trim()
  if (!raw || raw === 'local') return { id: LOCAL_WORKSPACE_HOST_ID }
  const id = Number(raw)
  if (Number.isInteger(id)) return { id }
  return { id: LOCAL_WORKSPACE_HOST_ID, legacyName: raw }
}

export function formatWorkspaceHostRef(ref: WorkspaceHostRef): string {
  return ref.legacyName ? `${ref.id}/${ref.legacyName}` : String(ref.id)
}

export async function resolveProgramerWorkspaceHost(
  ref: WorkspaceHostRef,
  tenantId: number,
  userId: number
) {
  if (ref.legacyName && !Number.isInteger(Number(ref.legacyName))) {
    return resolveWorkspaceHostController(tenantId, userId, ref.legacyName)
  }
  return resolveWorkspaceHostControllerById(tenantId, userId, ref.id)
}

export type ShellAiExecutor = (command: string, cwd: string) => Promise<string>

export function makeShellAiExecutor(
  workspaceHost: WorkspaceHostRef,
  tenantId: number,
  userId: number
): ShellAiExecutor {
  return async (command: string, cwd: string) => {
    const resolved = await resolveProgramerWorkspaceHost(
      workspaceHost,
      tenantId,
      userId
    )
    if (resolved.error) return ''
    const result = await resolved.controller.executeShell(command, cwd, 60_000)
    return result.output ?? ''
  }
}

export function makeWorkspaceHostFileOps(
  workspaceHost: WorkspaceHostRef,
  tenantId: number,
  userId: number
): WorkspaceHostFileOps {
  let controllerMemo: AbstractWorkspaceHostController | null = null
  async function getController() {
    if (!controllerMemo) {
      const resolved = await resolveProgramerWorkspaceHost(
        workspaceHost,
        tenantId,
        userId
      )
      if (resolved.error) throw new Error(resolved.error)
      controllerMemo = resolved.controller
    }
    return controllerMemo
  }
  return {
    exists: async (filePath) => (await getController()).exists(filePath),
    readFile: async (filePath) => (await getController()).readFile(filePath),
    writeFile: async (filePath, content, append) =>
      (await getController()).writeFile(filePath, content, append),
  }
}

function getStudioResolvedValue(
  resolved: string | undefined,
  key: string
): string | undefined {
  if (!resolved) return undefined
  for (const part of resolved.split(/\s+/)) {
    if (!part.startsWith(`${key}=`)) continue
    const value = part.slice(key.length + 1).trim()
    if (!value || /<[^>]+>/.test(value)) return undefined
    return value
  }
  return undefined
}

export interface ProgramerParam {
  workdir: string
  workspaceHost: WorkspaceHostRef
  aiExecutor: string
  model: string
}

export function getProgramerParam(clawgoal: ClawgoalAPI): ProgramerParam {
  const agentParam = clawgoal.agent.param as Record<string, string>
  const workflowInputs = clawgoal.getContext('workflowInputs') as
    | Record<string, unknown>
    | undefined
  const workspaceHostValue =
    workflowInputs?.workspaceHost ??
    agentParam?.workspaceHost ??
    LOCAL_WORKSPACE_HOST_ID
  return {
    workdir: String(
      workflowInputs?.workdir ??
        workflowInputs?.codespace ??
        agentParam?.workdir ??
        agentParam?.codespace ??
        ''
    ),
    workspaceHost: parseWorkspaceHostRef(workspaceHostValue),
    aiExecutor: String(
      workflowInputs?.aiExecutor ?? agentParam?.aiExecutor ?? 'opencode'
    ),
    model: String(workflowInputs?.model ?? agentParam?.model ?? 'default'),
  }
}

export function resolveFromStudioResolved(
  resolved: string | undefined,
  param: ProgramerParam
): Required<ProgramerParam> & { studioResolvedValid: boolean } {
  const workdir =
    getStudioResolvedValue(resolved, 'workdir') ??
    getStudioResolvedValue(resolved, 'codespace') ??
    param.workdir
  const workspaceHostValue = getStudioResolvedValue(resolved, 'workspaceHost')
  const workspaceHost = workspaceHostValue
    ? parseWorkspaceHostRef(workspaceHostValue)
    : param.workspaceHost
  return {
    workdir,
    workspaceHost,
    aiExecutor:
      getStudioResolvedValue(resolved, 'aiExecutor') ?? param.aiExecutor,
    model: getStudioResolvedValue(resolved, 'model') ?? param.model,
    studioResolvedValid: Boolean(resolved && workdir),
  }
}

export async function readWorkspaceFile(
  filePath: string,
  workspaceHost: WorkspaceHostRef,
  tenantId: number,
  userId: number,
  maxChars: number
): Promise<string> {
  const resolved = await resolveProgramerWorkspaceHost(
    workspaceHost,
    tenantId,
    userId
  )
  if (resolved.error) return ''
  const result = await resolved.controller.readFile(filePath, {
    maxLimits: maxChars,
  })
  if (result.error || !result.content) return ''
  return result.content.length > maxChars
    ? result.content.slice(0, maxChars) + '\n...(截断)'
    : result.content
}
