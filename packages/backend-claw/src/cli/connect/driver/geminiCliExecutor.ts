import { SpawnExecutor } from '../executor.js'

export class GeminiCliExecutor extends SpawnExecutor {
  constructor() {
    super({
      name: 'geminiCli',
      title: 'Gemini CLI',
      cmd: 'gemini',
      buildArgs: ({ prompt, model }) =>
        model ? ['-m', model, '-p', prompt] : ['-p', prompt],
    })
  }
}
