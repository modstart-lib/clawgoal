const activeWorkflowExecuteToolCallIds = new Map<string, string>()

function key(agentId: number, sessionId: number): string {
  return `${agentId}:${sessionId}`
}

export function setActiveWorkflowExecuteToolCallId(
  agentId: number,
  sessionId: number,
  toolCallId: string
): void {
  if (!agentId || !sessionId || !toolCallId) return
  activeWorkflowExecuteToolCallIds.set(key(agentId, sessionId), toolCallId)
}

export function getActiveWorkflowExecuteToolCallId(
  agentId: number,
  sessionId: number
): string | undefined {
  if (!agentId || !sessionId) return undefined
  return activeWorkflowExecuteToolCallIds.get(key(agentId, sessionId))
}

export function clearActiveWorkflowExecuteToolCallId(
  agentId: number,
  sessionId: number,
  toolCallId: string
): void {
  if (!agentId || !sessionId || !toolCallId) return
  const k = key(agentId, sessionId)
  if (activeWorkflowExecuteToolCallIds.get(k) === toolCallId) {
    activeWorkflowExecuteToolCallIds.delete(k)
  }
}
