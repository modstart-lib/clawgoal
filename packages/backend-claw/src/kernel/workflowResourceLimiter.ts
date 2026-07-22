const resourceQueues = new Map<string, Promise<void>>()

export function normalizeWorkflowResourcePath(input: string): string {
  return input.trim().replace(/[\\/]+$/, '')
}

export function buildWorkspaceResourceKey(input: {
  workspaceHostId: number | string
  workdir: string
  scope?: string
}): string {
  return [
    input.scope ?? 'workspace',
    String(input.workspaceHostId),
    normalizeWorkflowResourcePath(input.workdir),
  ].join(':')
}

export async function runWithWorkflowResourceLimit<T>(
  resourceKey: string,
  fn: () => Promise<T>
): Promise<T> {
  const release = await acquireWorkflowResourceLimit(resourceKey)
  try {
    return await fn()
  } finally {
    release()
  }
}

export async function acquireWorkflowResourceLimit(
  resourceKey: string
): Promise<() => void> {
  const previous = resourceQueues.get(resourceKey) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  const next = previous.catch(() => {}).then(() => current)
  resourceQueues.set(resourceKey, next)
  await previous.catch(() => {})
  let released = false
  return () => {
    if (released) return
    released = true
    release()
    if (resourceQueues.get(resourceKey) === next) {
      resourceQueues.delete(resourceKey)
    }
  }
}

export function getWorkflowResourceQueueSize(): number {
  return resourceQueues.size
}
