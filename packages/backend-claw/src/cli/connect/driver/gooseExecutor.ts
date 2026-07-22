import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'goose',
  title: 'Goose',
  detectCmd: 'goose',
  acpCmd: 'goose',
  acpArgs: ['acp'],
}

export class GooseExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
