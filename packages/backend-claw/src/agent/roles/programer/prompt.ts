export function buildCoderPrompt(input: {
  systemPrompt?: string
  taskText: string
  readmeContent?: string
}): string {
  const parts: string[] = []

  if (input.systemPrompt) {
    parts.push(input.systemPrompt)
  }

  if (input.taskText) {
    parts.push(input.taskText)
  }

  if (input.readmeContent) {
    parts.push(input.readmeContent)
  }

  return parts.join('\n\n')
}
