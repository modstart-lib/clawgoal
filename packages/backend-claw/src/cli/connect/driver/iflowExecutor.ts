import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'iflow',
  title: 'iFlow CLI',
  detectCmd: 'iflow',
  acpCmd: 'iflow',
  acpArgs: ['--experimental-acp'],
}

export class IflowExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
