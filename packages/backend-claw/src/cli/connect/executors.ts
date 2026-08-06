/**
 * cli/connect/executors.ts — Agent工具发现与运行的门面模块
 *
 * 外部消费者只需 import 本文件即可使用所有能力。
 */

import * as acp from './acp.js'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'fs'
import * as path from 'path'
import { execFileSync } from 'child_process'
import type { AiExecutorInfo, RunExecutorOptions } from './types.js'
import { AbstractWorkspaceHostExecutor, AcpHttpExecutor } from './executor.js'

// ─── 具体执行器（按工具名称独立文件，位于 driver/ 目录）───────────────────────
import { OpencodeExecutor } from './driver/opencodeExecutor.js'
import { ClaudeCodeExecutor } from './driver/claudeCodeExecutor.js'
import { CopilotExecutor } from './driver/copilotExecutor.js'
import { KiroCliExecutor } from './driver/kiroCliExecutor.js'
import { GooseExecutor } from './driver/gooseExecutor.js'
import { AuggieExecutor } from './driver/auggieExecutor.js'
import { KimiExecutor } from './driver/kimiExecutor.js'
import { DroidExecutor } from './driver/droidExecutor.js'
import { QoderExecutor } from './driver/qoderExecutor.js'
import { VibeExecutor } from './driver/vibeExecutor.js'
import { IflowExecutor } from './driver/iflowExecutor.js'
import { NanobotExecutor } from './driver/nanobotExecutor.js'
import { QwenExecutor } from './driver/qwenExecutor.js'
import { CodexExecutor } from './driver/codexExecutor.js'
import { ClaudeCodeAcpExecutor } from './driver/claudeCodeAcpExecutor.js'
import { CodebuddyExecutor } from './driver/codebuddyExecutor.js'
import { GithubCopilotExecutor } from './driver/githubCopilotExecutor.js'
import { GeminiCliExecutor } from './driver/geminiCliExecutor.js'
import { AiderExecutor } from './driver/aiderExecutor.js'
import { CursorExecutor } from './driver/cursorExecutor.js'

// ─── 类型重导出 ────────────────────────────────────────────────────────────────
export type {
  AiExecutorInfo,
  AiExecutorModelInfo,
  ProgressMessage,
  RunExecutorOptions,
} from './types.js'

// ─── 基类 & 工具重导出 ─────────────────────────────────────────────────────────
export {
  AbstractWorkspaceHostExecutor,
  AcpHttpExecutor,
  SpawnExecutor,
} from './executor.js'
export { AcpStdioExecutor } from './support/acpStdioExecutor.js'
export { detectModelsForExecutor } from './utils.js'

// ─── 具体执行器重导出 ──────────────────────────────────────────────────────────
export { OpencodeExecutor } from './driver/opencodeExecutor.js'
export { ClaudeCodeExecutor } from './driver/claudeCodeExecutor.js'
export { CopilotExecutor } from './driver/copilotExecutor.js'
export { KiroCliExecutor } from './driver/kiroCliExecutor.js'
export { GooseExecutor } from './driver/gooseExecutor.js'
export { AuggieExecutor } from './driver/auggieExecutor.js'
export { KimiExecutor } from './driver/kimiExecutor.js'
export { DroidExecutor } from './driver/droidExecutor.js'
export { QoderExecutor } from './driver/qoderExecutor.js'
export { VibeExecutor } from './driver/vibeExecutor.js'
export { IflowExecutor } from './driver/iflowExecutor.js'
export { NanobotExecutor } from './driver/nanobotExecutor.js'
export { QwenExecutor } from './driver/qwenExecutor.js'
export { CodexExecutor } from './driver/codexExecutor.js'
export { ClaudeCodeAcpExecutor } from './driver/claudeCodeAcpExecutor.js'
export { CodebuddyExecutor } from './driver/codebuddyExecutor.js'
export { GithubCopilotExecutor } from './driver/githubCopilotExecutor.js'
export { GeminiCliExecutor } from './driver/geminiCliExecutor.js'
export { AiderExecutor } from './driver/aiderExecutor.js'
export { CursorExecutor } from './driver/cursorExecutor.js'

// ─── 注册表 ────────────────────────────────────────────────────────────────────

const CONCRETE_EXECUTOR_CLASSES: (new () => AbstractWorkspaceHostExecutor)[] = [
  OpencodeExecutor,
  ClaudeCodeExecutor,
  CopilotExecutor,
  KiroCliExecutor,
  GooseExecutor,
  AuggieExecutor,
  KimiExecutor,
  DroidExecutor,
  QoderExecutor,
  VibeExecutor,
  IflowExecutor,
  NanobotExecutor,
  QwenExecutor,
  CodexExecutor,
  ClaudeCodeAcpExecutor,
  CodebuddyExecutor,
  GithubCopilotExecutor,
  GeminiCliExecutor,
  AiderExecutor,
  CursorExecutor,
]

/** 名称 → 构造器 O(1) 查找表 */
const CONCRETE_EXECUTOR_MAP = new Map<
  string,
  new () => AbstractWorkspaceHostExecutor
>()
for (const C of CONCRETE_EXECUTOR_CLASSES) {
  CONCRETE_EXECUTOR_MAP.set(new C().name, C)
}

const executorRegistry = new Map<string, AbstractWorkspaceHostExecutor>()

function resolveExecutor(name: string): AbstractWorkspaceHostExecutor | null {
  const registered = executorRegistry.get(name)
  if (registered) return registered
  const ConcreteClass = CONCRETE_EXECUTOR_MAP.get(name)
  if (ConcreteClass) return new ConcreteClass()
  if (name.startsWith('acp:')) return new AcpHttpExecutor(name.slice(4))
  return null
}

// ─── 发现 ─────────────────────────────────────────────────────────────────────

export async function discoverAiExecutors(): Promise<AiExecutorInfo[]> {
  executorRegistry.clear()
  const all: AbstractWorkspaceHostExecutor[] = []

  if (isTestAiExecutorMode()) {
    // Register all three executors so workflow validation passes
    const opencode = new OpencodeExecutor()
    const codex = new CodexExecutor()
    const claude = new ClaudeCodeExecutor()
    executorRegistry.set(opencode.name, opencode)
    executorRegistry.set(codex.name, codex)
    executorRegistry.set(claude.name, claude)
    return [
      {
        name: opencode.name,
        title: opencode.title,
        status: 'online',
        models: [{ name: 'default', title: 'default' }],
      },
      {
        name: codex.name,
        title: codex.title,
        status: 'online',
        models: [{ name: 'default', title: 'default' }],
      },
      {
        name: claude.name,
        title: claude.title,
        status: 'online',
        models: [{ name: 'default', title: 'default' }],
      },
    ]
  }

  const results = await Promise.all(
    CONCRETE_EXECUTOR_CLASSES.map(async (C) => {
      const executor = new C()
      const available = await executor.isAvailable()
      return { executor, available }
    })
  )
  for (const { executor, available } of results) {
    if (available) all.push(executor)
  }

  const acpBaseUrl = process.env['ACP_BASE_URL'] ?? acp.DEFAULT_BASE_URL
  if (await acp.detect(acpBaseUrl)) {
    try {
      const agents = await acp.listAgents(acpBaseUrl)
      for (const agent of agents) {
        all.push(new AcpHttpExecutor(agent.name, agent.description, acpBaseUrl))
      }
    } catch {
      /* skip */
    }
  }

  for (const executor of all) {
    executorRegistry.set(executor.name, executor)
  }
  return Promise.all(all.map((ex) => ex.toInfo()))
}

// ─── 执行 ─────────────────────────────────────────────────────────────────────

export async function runAiExecutor(opts: RunExecutorOptions): Promise<string> {
  const { name, prompt } = opts
  if (!prompt || !prompt.trim())
    throw new Error(`AiExecutor "${name}" requires a non-empty prompt`)
  if (isTestAiExecutorMode()) return runTestAiExecutor(opts)
  const executor = resolveExecutor(name)
  if (!executor) throw new Error(`Unknown aiExecutor: ${name}`)
  return executor.run(opts)
}

function isTestAiExecutorMode(): boolean {
  return (
    process.env.MOCK_LLM === '1' ||
    process.env.AUTO_TEST_MODE === '1' ||
    process.env.FRONTEND_TEST_KIND === 'biz'
  )
}

async function runTestAiExecutor(opts: RunExecutorOptions): Promise<string> {
  const cwd = opts.cwd || process.cwd()
  const prompt = opts.prompt || ''
  opts.onSession?.(opts.sessionContinueId || `test-${Date.now()}`)
  opts.onProgress?.({
    level: 'info',
    source: 'stdout',
    contentType: 'model',
    content: opts.model || 'default',
  })

  // 模拟外部 agent 反问：prompt 含 ask 关键词时向用户提问，等待回答后继续
  if (/\bask\b|反问/i.test(prompt) && opts.onAsk) {
    opts.onProgress?.({
      level: 'info',
      source: 'stdout',
      content: '测试执行器正在反问用户...',
    })
    const optionId = await opts.onAsk({
      askId: `extask-test-${Date.now()}`,
      question: '测试执行器反问：是否允许继续执行？',
      options: [
        { optionId: 'allow_once', label: '允许执行' },
        { optionId: 'deny', label: '拒绝' },
      ],
    })
    opts.onProgress?.({
      level: 'info',
      source: 'stdout',
      content: `用户已回答：${optionId}`,
    })
  }

  const changedFiles = applyTestWorkspaceChange(cwd, prompt)
  for (const file of changedFiles) {
    opts.onProgress?.({
      level: 'info',
      source: 'stdout',
      stageEvent: { type: 'start', title: `写入文件 ${file}` },
      content: `写入文件 ${file}`,
    })
    opts.onProgress?.({
      level: 'info',
      source: 'stdout',
      stageEvent: { type: 'end', title: `写入文件 ${file}`, success: true },
      content: `写入文件 ${file}`,
    })
  }

  opts.onProgress?.({
    level: 'info',
    source: 'stdout',
    contentType: 'model',
    content: `测试执行器已完成，修改 ${changedFiles.length} 个文件。`,
  })
  return `测试执行器已完成，修改 ${changedFiles.length} 个文件。`
}

function applyTestWorkspaceChange(cwd: string, prompt: string): string[] {
  const backendDir = path.join(cwd, 'backend')
  const frontendDir = path.join(cwd, 'frontend')
  const hasBackend = existsSync(backendDir)
  const hasFrontend = existsSync(frontendDir)
  const changed: string[] = []

  const appendReadmeDate = prompt.match(/(\d{4}-\d{2}-\d{2})/)
  if (appendReadmeDate && /README\.md/.test(prompt)) {
    for (const dir of [
      ...(hasBackend ? [backendDir] : []),
      ...(hasFrontend ? [frontendDir] : []),
    ]) {
      const file = path.join(dir, 'README.md')
      appendUniqueLine(file, `\n测试日期：${appendReadmeDate[1]}\n`)
      changed.push(file)
    }
    return changed
  }

  const filenames = Array.from(
    new Set(
      Array.from(
        prompt.matchAll(/[A-Za-z][A-Za-z0-9_-]*_\d+[A-Za-z0-9_-]*\.(?:ts|txt)/g)
      ).map((m) => m[0])
    )
  )

  if (filenames.length > 0) {
    for (const filename of filenames) {
      const targets = resolveTargetRepos(
        prompt,
        filename,
        backendDir,
        frontendDir
      )
      for (const dir of targets) {
        const file = path.join(dir, filename)
        writeFileEnsured(file, buildTestFileContent(filename, prompt))
        finalizeTestConflictResolution(dir, [filename], prompt)
        changed.push(file)
      }
    }
    return changed
  }

  const fallbackDir = hasBackend ? backendDir : cwd
  const fallbackFile = path.join(fallbackDir, `mock_change_${Date.now()}.txt`)
  writeFileEnsured(fallbackFile, `测试执行器变更\n\n${prompt.slice(0, 1000)}\n`)
  changed.push(fallbackFile)
  return changed
}

function resolveTargetRepos(
  prompt: string,
  filename: string,
  backendDir: string,
  frontendDir: string
): string[] {
  const hasBackend = existsSync(backendDir)
  const hasFrontend = existsSync(frontendDir)
  if (/前后端|后端和前端|前端和后端/.test(prompt)) {
    return [
      ...(hasBackend ? [backendDir] : []),
      ...(hasFrontend ? [frontendDir] : []),
    ]
  }
  if (/前端项目/.test(prompt) && !/后端项目/.test(prompt)) {
    return hasFrontend ? [frontendDir] : [path.dirname(filename)]
  }
  if (/后端项目/.test(prompt) && !/前端项目/.test(prompt)) {
    return hasBackend ? [backendDir] : [path.dirname(filename)]
  }
  const targets = []
  if (hasBackend) targets.push(backendDir)
  if (hasFrontend) targets.push(frontendDir)
  return targets.length > 0 ? targets : [process.cwd()]
}

function buildTestFileContent(filename: string, prompt: string): string {
  if (/fibonacci/i.test(filename + prompt)) {
    return [
      '/** Recursive fibonacci implementation. */',
      'export function fibRecursive(n: number): number {',
      '  return n <= 1 ? n : fibRecursive(n - 1) + fibRecursive(n - 2)',
      '}',
      '',
      '/** Iterative fibonacci implementation. */',
      'export function fibIterative(n: number): number {',
      '  let a = 0',
      '  let b = 1',
      '  for (let i = 0; i < n; i++) {',
      '    const next = a + b',
      '    a = b',
      '    b = next',
      '  }',
      '  return a',
      '}',
      '',
    ].join('\n')
  }
  if (/robots/i.test(filename + prompt)) {
    return [
      'User-agent: Baiduspider',
      'Allow: /',
      '',
      'User-agent: Googlebot',
      'Allow: /',
      '',
      'User-agent: *',
      'Disallow: /',
      '',
    ].join('\n')
  }
  if (/conflict/i.test(filename + prompt)) {
    return "export const VERSION = 'dev-branch-version'\n"
  }
  if (/cancel/i.test(filename + prompt)) {
    return `cancel test ${new Date().toISOString()}\n`
  }
  if (/utils/i.test(filename + prompt)) {
    return [
      '/** Returns a stable test utility message. */',
      'export function testUtilityMessage(): string {',
      "  return 'v2 完整实现'",
      '}',
      '',
    ].join('\n')
  }
  return `// Generated by test aiExecutor\n// ${prompt.slice(0, 500)}\n`
}

function writeFileEnsured(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
}

function appendUniqueLine(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const current = existsSync(file) ? readFileSync(file, 'utf8') : ''
  if (current.includes(content.trim())) return
  appendFileSync(file, content, 'utf8')
}

function finalizeTestConflictResolution(
  repoDir: string,
  files: string[],
  prompt: string
): void {
  if (
    !/合并时发生代码冲突|重新修复冲突|解决冲突|Merge conflict/i.test(prompt)
  ) {
    return
  }
  if (!existsSync(path.join(repoDir, '.git'))) return
  try {
    const unmerged = execFileSync(
      'git',
      ['diff', '--name-only', '--diff-filter=U'],
      { cwd: repoDir, encoding: 'utf8' }
    )
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean)
    const paths = Array.from(new Set([...unmerged, ...files]))
    if (paths.length === 0) return
    execFileSync('git', ['add', '--', ...paths], { cwd: repoDir })
    if (unmerged.length > 0) {
      execFileSync('git', ['commit', '-m', 'fix: resolve merge conflicts'], {
        cwd: repoDir,
        stdio: 'ignore',
      })
    }
  } catch {
    /* The caller will still collect diffs and surface any real merge failure. */
  }
}
