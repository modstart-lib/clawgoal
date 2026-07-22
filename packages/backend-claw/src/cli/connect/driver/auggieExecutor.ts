import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'auggie',
  title: 'Augment Code',
  detectCmd: 'auggie',
  acpCmd: 'auggie',
  acpArgs: ['--acp'],
}

export class AuggieExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
