import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'codebuddy',
  title: 'CodeBuddy',
  detectCmd: 'codebuddy',
  acpCmd: 'npx',
  acpArgs: ['-y', '@tencent-ai/codebuddy-code', '--acp'],
}

export class CodebuddyExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
