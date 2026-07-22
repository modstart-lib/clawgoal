import { SpawnExecutor } from '../executor.js'

export class AiderExecutor extends SpawnExecutor {
  constructor() {
    super({
      name: 'aider',
      title: 'Aider',
      cmd: 'aider',
      buildArgs: ({ prompt, model }) =>
        model
          ? ['--model', model, '--message', prompt, '--yes']
          : ['--message', prompt, '--yes'],
    })
  }
}
