import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'droid',
  title: 'Factory Droid',
  detectCmd: 'droid',
  acpCmd: 'droid',
  acpArgs: ['exec', '--output-format', 'acp'],
}

export class DroidExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
