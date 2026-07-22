import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'nanobot',
  title: 'Nano Bot',
  detectCmd: 'nanobot',
  acpCmd: 'nanobot',
  acpArgs: ['--experimental-acp'],
}

export class NanobotExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
