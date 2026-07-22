import { SpawnExecutor } from '../executor.js'
import { AbstractWorkspaceHostExecutor } from '../executor.js'
import { shellCheck } from '../utils.js'

export class CursorExecutor extends SpawnExecutor {
  constructor() {
    super({
      name: 'cursor',
      title: 'Cursor',
      cmd: 'cursor',
      buildArgs: () => {
        throw new Error('Cursor run is not implemented')
      },
      // macOS only: Cursor.app only exists on macOS
      isAvailable: async () =>
        AbstractWorkspaceHostExecutor.os === 'darwin' &&
        (await shellCheck('test -d /Applications/Cursor.app')),
    })
  }
}
