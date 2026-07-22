import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'copilot',
  title: 'GitHub Copilot',
  detectCmd: 'copilot',
  acpCmd: 'copilot',
  acpArgs: ['--acp', '--stdio'],
}

export class CopilotExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
