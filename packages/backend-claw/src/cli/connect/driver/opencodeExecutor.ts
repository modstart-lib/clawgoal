import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'opencode',
  title: 'OpenCode',
  detectCmd: 'opencode',
  acpCmd: 'opencode',
  acpArgs: ['acp'],
}

export class OpencodeExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
