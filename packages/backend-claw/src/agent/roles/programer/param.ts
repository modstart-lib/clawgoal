/**
 * param.ts — Parse workdir / workspaceHost / aiExecutor / model from workflow inputs & agent config.
 */
import { LOCAL_WORKSPACE_HOST_ID } from '../../../workspaceHost/controller.js'
import type { ClawgoalAPI } from '../../../kernel/dynamicCode.js'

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

export type ShellAiExecutor = (command: string, cwd: string) => Promise<string>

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
