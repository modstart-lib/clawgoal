import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'claudeCode',
  title: 'Claude Code',
  detectCmd: 'claude',
  acpCmd: 'claude',
  acpArgs: ['--experimental-acp'],
}

export class ClaudeCodeExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
