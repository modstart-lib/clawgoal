import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'qwen',
  title: 'Qwen Code',
  detectCmd: 'qwen',
  acpCmd: 'npx',
  acpArgs: ['-y', '@qwen-code/qwen-code', '--acp'],
}

export class QwenExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
