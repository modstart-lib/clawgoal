/**
 * OpenAI-compatible Chat Completions driver.
 * Uses native fetch so provider-specific fields such as reasoning_content stay intact.
 */

import {
  AIMessage,
  type BaseMessage,
  type ToolMessage,
} from '@langchain/core/messages'
import type { ModelConfig } from '../../utils/setting.js'
import { jsonParse, jsonStringify } from '../../utils/json.js'
import { logger } from '../../utils/logger'
import { getUserAgent } from '../../utils/utils.js'

const MAX_DEBUG_BODY = 12_000

type ChatCompletionMessage = Record<string, any>
type OpenAIChatResponse = Record<string, any>

function getToolCallIds(message: ChatCompletionMessage): string[] {
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : []
  return toolCalls
    .map((toolCall) => (typeof toolCall?.id === 'string' ? toolCall.id : ''))
    .filter(Boolean)
}

function messageContentToOpenAI(content: unknown): unknown {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content
  if (content == null) return ''
  return String(content)
}

export function baseMessageToOpenAIMessage(
  msg: BaseMessage
): ChatCompletionMessage {
  const type = msg._getType()
  if (type === 'system') {
    return { role: 'system', content: messageContentToOpenAI(msg.content) }
  }
  if (type === 'human') {
    return { role: 'user', content: messageContentToOpenAI(msg.content) }
  }
  if (type === 'tool') {
    const tool = msg as ToolMessage
    return {
      role: 'tool',
      content: messageContentToOpenAI(msg.content),
      tool_call_id: tool.tool_call_id,
    }
  }

  const ai = msg as AIMessage
  const additional = (ai.additional_kwargs ?? {}) as Record<string, any>
  const item: ChatCompletionMessage = {
    role: 'assistant',
    content: messageContentToOpenAI(ai.content),
  }
  const toolCalls = additional.tool_calls ?? ai.tool_calls
  if (Array.isArray(toolCalls) && toolCalls.length > 0) {
    item.tool_calls = toolCalls.map((tc: any) =>
      tc?.function
        ? tc
        : {
            id: tc.id,
            type: 'function',
            function: {
              name: tc.name,
              arguments:
                typeof tc.args === 'string'
                  ? tc.args
                  : jsonStringify(tc.args ?? {}),
            },
          }
    )
  }
  if (typeof additional.reasoning_content === 'string') {
    item.reasoning_content = additional.reasoning_content
  }
  return item
}

export function openAIMessageToAIMessage(
  message: ChatCompletionMessage
): AIMessage {
  const reasoningContent =
    typeof message.reasoning_content === 'string'
      ? message.reasoning_content
      : undefined
  const rawToolCalls = Array.isArray(message.tool_calls)
    ? message.tool_calls
    : []
  const toolCalls = rawToolCalls.map((tc: any) => ({
    id: tc.id || '',
    name: tc.function?.name || tc.name,
    args:
      typeof tc.function?.arguments === 'string'
        ? jsonParse(tc.function.arguments || '{}')
        : tc.function?.arguments || tc.args || {},
  }))

  return new AIMessage({
    content: message.content ?? '',
    tool_calls: toolCalls,
    additional_kwargs: {
      ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
      ...(rawToolCalls.length > 0 ? { tool_calls: rawToolCalls } : {}),
    },
  })
}

function resolveChatCompletionsUrl(config: ModelConfig): string {
  const base = (config.apiBase || 'https://api.openai.com/v1').replace(
    /\/$/,
    ''
  )
  if (/\/chat\/completions(\?|$|#)/i.test(base)) return base
  return `${base}/chat/completions`
}

function buildHeaders(config: ModelConfig): Record<string, string> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'user-agent': getUserAgent(),
  }
  if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`
  return headers
}

function normalizeTools(tools?: any[]): any[] | undefined {
  if (!tools || tools.length === 0) return undefined
  return tools.map((tool) =>
    tool?.type === 'function'
      ? tool
      : {
          type: 'function',
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          },
        }
  )
}

export function buildOpenAIChatRequestBody(params: {
  model: string
  messages: BaseMessage[]
  tools?: any[]
  temperature: number
  maxTokens?: number
}): Record<string, unknown> {
  return {
    model: params.model,
    messages: params.messages.map((msg) => baseMessageToOpenAIMessage(msg)),
    ...(params.tools && params.tools.length > 0 ? { tools: params.tools } : {}),
    temperature: params.temperature,
    ...(params.maxTokens ? { max_tokens: params.maxTokens } : {}),
  }
}

export async function nativeOpenAIChatCompletion(params: {
  config: ModelConfig
  messages: BaseMessage[]
  tools?: any[]
  temperature: number
  maxTokens?: number
}): Promise<{
  message: AIMessage
  responseBody: OpenAIChatResponse
  usage: OpenAIChatResponse['usage']
  requestBody: Record<string, unknown>
}> {
  const requestBody = buildOpenAIChatRequestBody({
    model: params.config.model,
    messages: params.messages,
    tools: normalizeTools(params.tools),
    temperature: params.temperature,
    maxTokens: params.maxTokens,
  })
  const res = await fetch(resolveChatCompletionsUrl(params.config), {
    method: 'POST',
    headers: buildHeaders(params.config),
    body: jsonStringify(requestBody),
  })
  const text = await res.text()
  let body: OpenAIChatResponse
  try {
    body = text ? jsonParse(text) : {}
  } catch {
    if (!res.ok) {
      logger.warn(
        {
          scope: 'openai-native',
          status: res.status,
          url: resolveChatCompletionsUrl(params.config).slice(0, 512),
          bodyPreview: text.slice(0, MAX_DEBUG_BODY),
        },
        'OpenAICompat.ChatCompletions.NonJsonBody'
      )
    }
    throw new Error(text || `OpenAI HTTP ${res.status}`)
  }

  const choices = Array.isArray(body.choices) ? body.choices : []
  if (!res.ok || choices.length === 0) {
    const serialized = jsonStringify(body)
    logger.warn(
      {
        scope: 'openai-native',
        status: res.status,
        ok: res.ok,
        url: resolveChatCompletionsUrl(params.config).slice(0, 512),
        choicesLength: choices.length,
        responseBodyPreview: serialized.slice(0, MAX_DEBUG_BODY),
        responseBodyTotalLength: serialized.length,
      },
      choices.length === 0
        ? 'OpenAICompat.ChatCompletions.EmptyChoices'
        : 'OpenAICompat.ChatCompletions.HttpErrorBody'
    )
    const errorMessage =
      body.error?.message ||
      body.message ||
      serialized ||
      `OpenAI HTTP ${res.status}`
    throw new Error(String(errorMessage))
  }

  return {
    message: openAIMessageToAIMessage(choices[0].message ?? {}),
    responseBody: body,
    usage: body.usage,
    requestBody,
  }
}

export async function nativeOpenAIChatStream(params: {
  config: ModelConfig
  messages: BaseMessage[]
  temperature: number
  maxTokens?: number
}): Promise<AsyncIterable<{ content: string }>> {
  const requestBody = {
    ...buildOpenAIChatRequestBody({
      model: params.config.model,
      messages: params.messages,
      temperature: params.temperature,
      maxTokens: params.maxTokens,
    }),
    stream: true,
  }
  const res = await fetch(resolveChatCompletionsUrl(params.config), {
    method: 'POST',
    headers: buildHeaders(params.config),
    body: jsonStringify(requestBody),
  })
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '')
    logger.warn(
      {
        scope: 'openai-native',
        status: res.status,
        url: resolveChatCompletionsUrl(params.config).slice(0, 512),
        bodyPreview: text.slice(0, MAX_DEBUG_BODY),
      },
      'OpenAICompat.ChatCompletions.StreamHttpError'
    )
    throw new Error(text || `OpenAI HTTP ${res.status}`)
  }

  const stream = res.body
  return (async function* () {
    const decoder = new TextDecoder()
    let buffer = ''
    for await (const chunk of stream as any) {
      buffer += decoder.decode(chunk, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) continue
        const data = trimmed.slice(5).trim()
        if (!data || data === '[DONE]') continue
        const parsed = jsonParse(data)
        const content = parsed.choices?.[0]?.delta?.content
        if (typeof content === 'string' && content) yield { content }
      }
    }
  })()
}
