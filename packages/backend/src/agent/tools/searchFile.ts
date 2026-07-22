import type { AgentToolContext, ToolDefinition, ToolResult } from './index.js'

export const searchFileDefinition: ToolDefinition = {
  name: 'search_file',
  description:
    'Search for matching content in a file, with regex support. Returns all matching lines.',
  parameters: {
    type: 'object',
    properties: {
      reasoning: {
        type: 'string',
        description:
          'Reason for this action: explain why this file needs to be searched and how the results will be used',
      },
      filename: {
        type: 'string',
        description: 'Filename to search',
      },
      pattern: {
        type: 'string',
        description: 'Search pattern — plain string or regular expression',
      },
      isRegex: {
        type: 'boolean',
        description: 'Whether to use regex (default: false)',
      },
    },
    required: ['reasoning', 'filename', 'pattern'],
  },
}

export async function searchFileTool(
  args: {
    reasoning?: string
    filename?: string
    pattern?: string
    isRegex?: boolean
  },
  context: AgentToolContext
): Promise<ToolResult> {
  const { reasoning, filename, pattern, isRegex = false } = args
  const { executor } = context
  try {
    if (!filename) throw new Error('filename is required')
    if (!pattern) throw new Error('pattern is required')
    executor.logger.info(
      { reasoning, filename, pattern, isRegex },
      '[tool:search_file] Starting file search'
    )
    const regex = isRegex ? new RegExp(pattern, 'gi') : pattern
    const results = await executor.file.search(filename, regex)
    executor.logger.info(
      { filename, matchCount: results.length },
      '[tool:search_file] Search complete'
    )

    return {
      success: true,
      output: JSON.stringify({
        filename,
        pattern,
        matchCount: results.length,
        results: results.slice(0, 50),
      }),
      meta: {
        filename,
        pattern,
        matchCount: results.length,
        message: `文件 ${filename} 搜索完成，匹配 ${results.length} 条。`,
      },
    }
  } catch (error: any) {
    executor.logger.error(
      { filename, pattern, error: error.message },
      '[tool:search_file] Search failed'
    )
    return {
      success: false,
      output: '',
      error: error.message,
    }
  }
}
