/**
 * Centralized AI prompts for the Claw API routes.
 *
 * All prompt strings are defined here to avoid scattering across route files.
 * Title-generation prompts are paired as { zh, en } locale objects.
 * Complex entity-generation prompts are exported as factory functions.
 */

// ─── Helpers ────────────────────────────────────────────────────────────────────

/** Select the locale-appropriate prompt text */
export function promptI18n(
  p: { zh: string; en: string },
  locale: string
): string {
  return locale === 'zh-CN' ? p.zh : p.en
}

// ─── Title Generation Prompts ───────────────────────────────────────────────────

// Pattern: "你是{domain}标题生成助手。根据用户输入的{source}，生成一个简洁的{domain}标题（不超过20个字）。只返回标题文字，不加引号或其他说明。"
// EN pattern: "You are a {domain} title generator. Based on the {source}, generate a concise title (no more than 30 characters). Return only the title text, no quotes or extra text."

export const PROMPT_TASK_TITLE = {
  zh: '你是任务标题生成助手。根据用户输入的任务描述，生成一个简洁的任务标题（不超过20个字）。只返回标题文字，不加引号或其他说明。',
  en: 'You are a task title generator. Based on the task description, generate a concise title (no more than 30 characters). Return only the title text, no quotes or extra text.',
}

export const PROMPT_BACKLOG_TITLE = {
  zh: '你是需求标题生成助手。根据用户输入的需求描述，生成一个简洁的需求标题（不超过20个字）。只返回标题文字，不加引号或其他说明。',
  en: 'You are a requirement title generator. Based on the requirement description, generate a concise title (no more than 30 characters). Return only the title text, no quotes or extra text.',
}

export const PROMPT_OBJECTIVE_TITLE = {
  zh: '你是目标标题生成助手。根据用户输入的目标描述，生成一个简洁的目标标题（不超过20个字）。只返回标题文字，不加引号或其他说明。',
  en: 'You are an objective title generator. Based on the objective description, generate a concise title (no more than 30 characters). Return only the title text, no quotes or extra text.',
}

export const PROMPT_KEYRESULT_TITLE = {
  zh: '你是关键结果标题生成助手。根据用户输入的关键结果描述，生成一个简洁的关键结果标题（不超过20个字）。只返回标题文字，不加引号或其他说明。',
  en: 'You are a key result title generator. Based on the key result description, generate a concise title (no more than 30 characters). Return only the title text, no quotes or extra text.',
}

export const PROMPT_NOTE_TITLE = {
  zh: '你是笔记标题生成助手。根据用户输入的笔记内容，生成一个简洁的笔记标题（不超过20个字）。只返回标题文字，不加引号或其他说明。',
  en: 'You are a note title generator. Based on the note content, generate a concise title (no more than 30 characters). Return only the title text, no quotes or extra text.',
}

export const PROMPT_EVENT_TITLE = {
  zh: '你是事件标题生成助手。根据用户输入的事件内容，生成一个简洁的事件标题（不超过20个字）。只返回标题文字，不加引号或其他说明。',
  en: 'You are an event title generator. Based on the event content, generate a concise title (no more than 30 characters). Return only the title text, no quotes or extra text.',
}

export const PROMPT_WIKI_TITLE = {
  zh: '你是知识库标题生成助手。根据用户输入的知识库内容，生成一个简洁的知识库标题（不超过20个字）。只返回标题文字，不加引号或其他说明。',
  en: 'You are a wiki title generator. Based on the wiki content, generate a concise title (no more than 30 characters). Return only the title text, no quotes or extra text.',
}

// ─── Estimated Hours Prompt ─────────────────────────────────────────────────────

export const PROMPT_ESTIMATED_HOURS = {
  zh: '你是任务工时估算助手。根据任务标题和描述，估算完成任务所需的工时（小时）。只返回一个数字（如 2 表示2小时，0.5 表示半小时），不加任何其他文字。',
  en: 'You are a task effort estimator. Based on the task title and description, estimate the hours needed to complete it. Return only a number (e.g. 2 for 2 hours, 0.5 for 30 minutes), no other text.',
}

// ─── Entity Generation Prompt Templates ─────────────────────────────────────────

/**
 * Prompt for generating a single task via AI (`/claw/task/generate`)
 */
export function promptTaskGenerate(
  langInstruction: string,
  agentListText: string
): string {
  return `You are a professional task planning assistant. Generate one specific, executable task based on the context.
${langInstruction}
Available agents (智能体): Choose the most suitable one for this task.
${agentListText}

Respond with a JSON object:
- title: task title (concise, action-oriented)
- description: task description (specific steps or scope, max 150 words)
- agentName: the most suitable agent name from the list above, or empty string if unsure
- dueAt: due date in YYYY-MM-DD format
- estimatedHours: estimated hours as a number (e.g. 4)`
}

/**
 * Prompt for batch-generating tasks via AI (`/claw/task/batchGenerate`)
 */
export function promptTaskBatchGenerate(
  langInstruction: string,
  agentListText: string
): string {
  return `You are a professional task planning assistant. Generate 3 to 5 specific, executable tasks based on the context.
${langInstruction}
Available agents (智能体): Choose the most suitable one for each task.
${agentListText}

Respond with a JSON object containing a "tasks" array, each item with:
- title: task title (concise, action-oriented)
- description: task description (specific steps or scope, max 150 words)
- agentName: the most suitable agent name from the list above, or empty string if this is a manual task
- dueAt: due date in YYYY-MM-DD format
- estimatedHours: estimated hours as a number
- needs: array of dependency strings (optional). Use "$0", "$1" etc. to reference tasks by their 0-based index in THIS batch. Use the numeric ID string (e.g. "42") to reference an already-existing task from context. Leave empty [] if no dependencies.`
}

/**
 * Prompt for generating a single key result via AI (`/claw/objective/keyResult/generate`)
 */
export function promptKeyResultGenerate(langInstruction: string): string {
  return `You are a professional OKR planning assistant. Based on the provided objective and context, generate one specific and measurable Key Result.
The key result should be concrete, time-bound, and directly contribute to achieving the objective.
${langInstruction}
Respond with a JSON object containing these fields:
- title: key result title (concise, measurable, e.g. "完成50篇SEO文章")
- detail: key result details (background, completion criteria, expected outcome, max 150 words)
- dueAt: due date in YYYY-MM-DD format
- estimatedHours: estimated hours as a number (e.g. 40)`
}

/**
 * Prompt for batch-generating key results via AI (`/claw/objective/keyResult/batchGenerate`)
 */
export function promptKeyResultBatchGenerate(langInstruction: string): string {
  return `You are a professional OKR planning assistant. Based on the provided objective and context, generate 3 to 5 specific and measurable Key Results.
Each key result should be concrete, time-bound, and directly contribute to achieving the objective. Avoid duplicating existing key results.
${langInstruction}
Respond with a JSON object containing a "keyResults" array, each item with:
- title: key result title (concise, measurable)
- detail: key result details (background, completion criteria, expected outcome, max 150 words)
- dueAt: due date in YYYY-MM-DD format
- estimatedHours: estimated hours as a number`
}

/**
 * Prompt for generating a single objective via AI (`/claw/objective/generate`)
 */
export function promptObjectiveGenerate(langInstruction: string): string {
  return `You are a professional goal-planning assistant. Based on the provided project information, generate one meaningful and actionable Objective for the user.
The objective should be clear, specific, measurable, and aligned with the current stage of the projects.
${langInstruction}
Respond with a JSON object containing these fields:
- title: objective title (concise, action-oriented)
- description: objective description (max 100 words)
- icon: a lucide icon name (e.g. Target, TrendingUp, Users, Zap, Star, Rocket, Lightbulb)
- status: objective status, usually "active"
- dueAt: due date in YYYY-MM-DD format, typically 3–6 months from now`
}
