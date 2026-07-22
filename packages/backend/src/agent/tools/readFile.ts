import type { AgentToolContext, ToolDefinition, ToolResult } from './index.js'

export const readFileDefinition: ToolDefinition = {
  name: 'read_file',
  description:
    'Read the content of task-related files. Supports reading the entire file or a specific line range.',
  parameters: {
    type: 'object',
    properties: {
      reasoning: {
        type: 'string',
        description:
          'Reason for this action: explain why this file needs to be read and how its content will be used',
      },
      filename: {
        type: 'string',
        description: 'Filename to read, e.g. meta.json, content.md',
      },
      startLine: {
        type: 'number',
        description: 'Start line number (optional, 1-based)',
      },
      endLine: {
        type: 'number',
        description: 'End line number (optional, inclusive)',
      },
    },
    required: ['reasoning', 'filename'],
  },
}

export async function readFileTool(
  args: {
    reasoning?: string
    filename?: string
    startLine?: number
    endLine?: number
  },
  context: AgentToolContext
): Promise<ToolResult> {
  const { reasoning, filename, startLine, endLine } = args
  const { executor } = context
  try {
    if (!filename) throw new Error('filename is required')
    executor.logger.info(
      { reasoning, filename, startLine, endLine },
      '[tool:read_file] Starting file read'
    )
    const content = await executor.file.read(filename, {
      startLine,
      endLine,
    })
    executor.logger.info(
      { filename, contentLength: content.length },
      '[tool:read_file] File read successfully'
    )
    return {
      success: true,
      output: JSON.stringify({
        filename,
        content,
        lines: content.split('\n').length,
      }),
      meta: {
        filename,
        lines: content.split('\n').length,
        message: `文件 ${filename} 读取成功。`,
      },
    }
  } catch (error: any) {
    executor.logger.error(
      { filename, error: error.message },
      '[tool:read_file] File read failed'
    )
    return {
      success: false,
      output: '',
      error: error.message,
    }
  }
}
