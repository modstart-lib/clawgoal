import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'kimi',
  title: 'Kimi CLI',
  detectCmd: 'kimi',
  acpCmd: 'kimi',
  acpArgs: ['acp'],
}

export class KimiExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
