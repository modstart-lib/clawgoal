import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'qoder',
  title: 'Qoder',
  detectCmd: 'qodercli',
  acpCmd: 'qodercli',
  acpArgs: ['--acp'],
}

export class QoderExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
