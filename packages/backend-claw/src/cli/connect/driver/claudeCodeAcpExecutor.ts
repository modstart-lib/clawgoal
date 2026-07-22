import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'claudeCodeAcp',
  title: 'Claude Code (ACP Bridge)',
  detectCmd: 'claude-code-acp',
  acpCmd: 'npx',
  acpArgs: ['-y', '@zed-industries/claude-agent-acp@latest'],
}

export class ClaudeCodeAcpExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
