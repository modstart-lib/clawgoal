/**
 * prompt.ts — Build prompt for coder (develop / conflict mode).
 *
 * AI executor is prohibited from running git commands (enforced by backend).
 */

const GIT_PROHIBITION = [
  '不要执行任何 git 命令。',
  '不要创建、切换、删除分支。',
  '不要 add、commit、push、merge、reset。',
  '你只需要修改文件内容；分支、提交、diff、合并由系统处理。',
].join('\n')

const CONFLICT_RESOLUTION = [
  '',
  '--- 冲突解决说明 ---',
  '当前是冲突修复模式，需要在当前开发分支上解决合并冲突。',
  '请按以下步骤处理：',
  '1. 查找包含冲突标记（<<<<<<<, =======, >>>>>>>）的文件',
  '2. 根据原始任务需求和主分支最新代码，决定如何合并冲突',
  '3. 移除所有冲突标记，保留正确的最终代码',
  '4. 不要更改其他无关文件',
].join('\n')

export function buildCoderPrompt(input: {
  systemPrompt?: string
  taskText: string
  feedback?: string
  readmeContent?: string
  isConflict: boolean
}): string {
  const parts: string[] = []

  if (!input.feedback && input.systemPrompt) {
    parts.push(input.systemPrompt)
  }

  if (input.feedback) {
    parts.push(`原始任务：\n${input.taskText}`)
    parts.push(input.feedback)
  } else if (input.taskText) {
    parts.push(input.taskText)
  }

  if (!input.feedback && input.readmeContent) {
    parts.push(input.readmeContent)
  }

  parts.push('', GIT_PROHIBITION)

  if (input.isConflict) {
    parts.push(CONFLICT_RESOLUTION)
  }

  return parts.join('\n\n')
}

export function buildCoderRetryHint(input: {
  rejectionReason: string
  changedFiles: string[]
}): string {
  return [
    '⚠️ 上次代码审核被拒绝，已切回开发分支，请继续修改。',
    `拒绝原因：${input.rejectionReason}`,
    input.changedFiles.length > 0
      ? `需要修改的文件：${input.changedFiles.join(', ')}`
      : '',
    '请根据审核意见修改后重新提交。',
  ]
    .filter(Boolean)
    .join('\n')
}

export function buildConflictHint(failedResults: string[]): string {
  return [
    '⚠️ 合并时发生代码冲突，需要切回开发分支修复冲突后重新提交。',
    `冲突详情：\n${failedResults.join('\n')}`,
    '请执行以下步骤：',
    '1. 拉取最新 mainBranch',
    '2. 在当前开发分支上执行 git merge <mainBranch>，将主分支变更合并进来',
    '3. 根据原始任务、当前改动和主分支最新代码解决冲突',
    '4. 解决完成后不要直接合并到主分支，重新计算开发分支与 mainBranch 的 diff',
    '5. 创建新的审核信息并等待用户再次审核',
  ].join('\n')
}
