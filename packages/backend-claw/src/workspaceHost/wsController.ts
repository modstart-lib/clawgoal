import { getClawWorkspaceHostWs } from '../index.js'
import { clawDb } from '../storage/store/index.js'
import type { WorkspaceHostRow } from '../storage/store/index.js'
import {
  AbstractWorkspaceHostController,
  WORKSPACE_HOST_FILE_CHUNK_BYTES,
  WORKSPACE_HOST_FILE_DIRECT_MAX_BYTES,
  type IWorkspaceHostController,
  type SendRunAiExecutorOpts,
  type WorkspaceHostDirListResult,
  type WorkspaceHostFileStatResult,
  type WorkspaceHostShellResult,
} from './controller.js'
import { createHash } from 'node:crypto'

/**
 * WS 远程工作主机控制器
 * 封装对 WorkspaceHostWebsocketService 的调用，使其与 LocalWorkspaceHostController 实现相同的 IWorkspaceHostController 接口
 */
export class RemoteWorkspaceHostController
  extends AbstractWorkspaceHostController
  implements IWorkspaceHostController
{
  constructor(private readonly workspaceHostId: number) {
    super()
  }

  getWorkspaceHostRow(): WorkspaceHostRow {
    const row = clawDb.findWorkspaceHostById(this.workspaceHostId)
    if (!row)
      throw new Error(`WorkspaceHost id=${this.workspaceHostId} not found`)
    return row
  }

  sendExecute(sessionId: string, opts: SendRunAiExecutorOpts): boolean {
    return getClawWorkspaceHostWs().sendExecute(this.workspaceHostId, {
      sessionId,
      name: opts.name,
      prompt: opts.prompt,
      cwd: opts.cwd,
      model: opts.model,
      sessionContinueId: opts.sessionContinueId,
    })
  }

  requestSync(_tenantId: number, _userId: number): boolean {
    return getClawWorkspaceHostWs().requestSync(this.workspaceHostId)
  }

  getSystemInfo(): Promise<{ info?: string; error?: string }> {
    return getClawWorkspaceHostWs().requestSystemInfo(this.workspaceHostId)
  }

  executeShell(
    command: string,
    cwd?: string,
    timeoutMs = 60_000
  ): Promise<WorkspaceHostShellResult> {
    return getClawWorkspaceHostWs().requestShell(
      this.workspaceHostId,
      command,
      cwd,
      timeoutMs
    )
  }

  async exists(filePath: string): Promise<boolean> {
    const result = await this.stat(filePath)
    return result.exists === true && !result.error
  }

  readFile(
    filePath: string,
    opts: { startLine?: number; endLine?: number; maxLimits?: number } = {}
  ): Promise<{ content?: string; error?: string }> {
    return getClawWorkspaceHostWs().requestFileRead(
      this.workspaceHostId,
      filePath,
      opts
    )
  }

  stat(filePath: string): Promise<WorkspaceHostFileStatResult> {
    return getClawWorkspaceHostWs().requestFileStat(
      this.workspaceHostId,
      filePath
    )
  }

  listDir(
    dirPath: string,
    opts: {
      recursive?: boolean
      maxDepth?: number
      include?: string
      limit?: number
    } = {}
  ): Promise<WorkspaceHostDirListResult> {
    return getClawWorkspaceHostWs().requestDirList(
      this.workspaceHostId,
      dirPath,
      opts
    )
  }

  writeFile(
    filePath: string,
    content: string,
    append: boolean
  ): Promise<{ error?: string }> {
    if (
      !append &&
      Buffer.byteLength(content, 'utf8') > WORKSPACE_HOST_FILE_DIRECT_MAX_BYTES
    ) {
      return this.writeFileByChunk(filePath, content)
    }
    return getClawWorkspaceHostWs().requestFileWrite(
      this.workspaceHostId,
      filePath,
      content,
      append
    )
  }

  writeFileStart(
    filePath: string,
    size: number,
    sha256: string,
    chunkSize: number
  ): Promise<{ uploadId?: string; success?: boolean; error?: string }> {
    return getClawWorkspaceHostWs().requestFileWriteStart(
      this.workspaceHostId,
      filePath,
      size,
      sha256,
      chunkSize
    )
  }

  writeFileChunk(
    filePath: string,
    uploadId: string | undefined,
    offset: number,
    contentBase64: string,
    bytes: number
  ): Promise<{ success?: boolean; bytes?: number; error?: string }> {
    return getClawWorkspaceHostWs().requestFileWriteChunk(
      this.workspaceHostId,
      filePath,
      uploadId,
      offset,
      contentBase64,
      bytes
    )
  }

  writeFileFinish(
    filePath: string,
    uploadId: string | undefined,
    size: number,
    sha256: string
  ): Promise<{
    success?: boolean
    size?: number
    sha256?: string
    error?: string
  }> {
    return getClawWorkspaceHostWs().requestFileWriteFinish(
      this.workspaceHostId,
      filePath,
      uploadId,
      size,
      sha256
    )
  }

  private async writeFileByChunk(
    filePath: string,
    content: string
  ): Promise<{ error?: string }> {
    const contentBuffer = Buffer.from(content, 'utf8')
    const size = contentBuffer.length
    const sha256 = sha256Buffer(contentBuffer)
    const start = await this.writeFileStart(
      filePath,
      size,
      sha256,
      WORKSPACE_HOST_FILE_CHUNK_BYTES
    )
    if (start.error) return { error: start.error }
    if (start.success === false)
      return { error: 'Chunked file write failed to start' }

    for (
      let offset = 0;
      offset < size;
      offset += WORKSPACE_HOST_FILE_CHUNK_BYTES
    ) {
      const buffer = contentBuffer.subarray(
        offset,
        Math.min(offset + WORKSPACE_HOST_FILE_CHUNK_BYTES, size)
      )
      const chunk = await this.writeFileChunk(
        filePath,
        start.uploadId,
        offset,
        buffer.toString('base64'),
        buffer.length
      )
      if (chunk.error) return { error: chunk.error }
      if (chunk.success === false || chunk.bytes !== buffer.length) {
        return {
          error: `Chunked file write failed at offset ${offset}: expected ${buffer.length} bytes, got ${chunk.bytes ?? 0}`,
        }
      }
    }

    const finish = await this.writeFileFinish(
      filePath,
      start.uploadId,
      size,
      sha256
    )
    if (finish.error) return { error: finish.error }
    if (
      finish.success !== true ||
      finish.size !== size ||
      finish.sha256 !== sha256
    ) {
      return { error: 'Chunked file write verification failed' }
    }
    return {}
  }

  grep(
    pattern: string,
    searchPath: string,
    opts: { recursive?: boolean; ignoreCase?: boolean; include?: string } = {}
  ): Promise<{ output?: string; error?: string }> {
    return getClawWorkspaceHostWs().requestGrep(
      this.workspaceHostId,
      pattern,
      searchPath,
      opts
    )
  }
}

export const WsWorkspaceHostController = RemoteWorkspaceHostController

function sha256Buffer(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}
