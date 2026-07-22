import {
  AcpStdioExecutor,
  type AcpBackendDef,
} from '../support/acpStdioExecutor.js'

const backend: AcpBackendDef = {
  name: 'vibe',
  title: 'Mistral Vibe',
  detectCmd: 'vibe-acp',
  acpCmd: 'vibe-acp',
  acpArgs: [],
}

export class VibeExecutor extends AcpStdioExecutor {
  constructor() {
    super(backend)
  }
}
