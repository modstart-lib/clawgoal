import type { AgentToolContext, ToolDefinition, ToolResult } from './index.js'

export const writeFileDefinition: ToolDefinition = {
  name: 'write_file',
  description:
    'Write content to a file. Supports overwrite (append=false) and append (append=true) modes. Changes are immediately persisted to the database.',
  parameters: {
    type: 'object',
    properties: {
      reasoning: {
        type: 'string',
        description:
          'Reason for this action: explain why this file needs to be written and what the written content will achieve',
      },
      filename: {
        type: 'string',
        description: 'Filename to write to',
      },
      content: {
        type: 'string',
        description: 'Content to write',
      },
      append: {
        type: 'boolean',
        description:
          'Append mode: true = append to end of file, false = overwrite entire file (default: false)',
      },
    },
    required: ['reasoning', 'filename', 'content'],
  },
}

export async function writeFileTool(
  args: {
    reasoning?: string
    filename?: string
    content?: string
    append?: boolean
  },
  context: AgentToolContext
): Promise<ToolResult> {
  const { reasoning, filename, content, append = false } = args
  const { executor } = context
  try {
    if (!filename) throw new Error('filename is required')
    if (content === undefined) throw new Error('content is required')
    executor.logger.info(
      {
        reasoning,
        filename,
        contentLength: content.length,
        append,
      },
      '[tool:write_file] Starting file write'
    )
    await executor.file.write(filename, content, { append })
    const bytesWritten = Buffer.byteLength(content, 'utf-8')
    executor.logger.info(
      {
        filename,
        bytesWritten,
      },
      '[tool:write_file] File write successful'
    )

    return {
      success: true,
      output: JSON.stringify({
        filename,
        bytesWritten,
        mode: append ? 'append' : 'overwrite',
      }),
      meta: {
        filename,
        bytesWritten,
        mode: append ? 'append' : 'overwrite',
        message: `文件 ${filename} 写入成功。`,
      },
    }
  } catch (error: any) {
    executor.logger.error(
      { filename, error: error.message },
      '[tool:write_file] File write failed'
    )
    return {
      success: false,
      output: '',
      error: error.message,
    }
  }
}
