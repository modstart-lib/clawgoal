import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'codex',
  title: 'Codex',
  detectCmd: 'codex',
  acpCmd: 'npx',
  acpArgs: ['-y', '@zed-industries/codex-acp@latest'],
}

export class CodexExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
