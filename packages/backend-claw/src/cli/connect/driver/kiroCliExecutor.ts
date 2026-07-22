import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'kiroCli',
  title: 'Kiro CLI',
  detectCmd: 'kiro-cli',
  acpCmd: 'kiro-cli',
  acpArgs: ['acp'],
}

export class KiroCliExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
