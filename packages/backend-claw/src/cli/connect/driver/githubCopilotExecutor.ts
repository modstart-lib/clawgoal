import { SpawnExecutor } from '../executor.js'
import { commandExists, shellCheck } from '../utils.js'

export class GithubCopilotExecutor extends SpawnExecutor {
  constructor() {
    super({
      name: 'githubCopilot',
      title: 'GitHub Copilot (gh)',
      cmd: 'gh',
      buildArgs: ({ prompt }) => ['copilot', 'suggest', '-t', 'shell', prompt],
      isAvailable: async () =>
        (await commandExists('gh')) &&
        (await shellCheck('gh copilot --version 2>/dev/null')),
    })
  }
}
