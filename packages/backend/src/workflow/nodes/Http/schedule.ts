import type {
  NodeRunController,
  NodeRunParam,
  NodeRunResult,
  WorkflowExecuteContext,
  WorkflowNode,
  WorkflowSchedule,
} from '../../type.js'
import { wt, wtl } from '../../i18n.js'
import { getUserAgent } from '../../../utils/utils.js'
import { safeJsonParse } from '../../../utils/json.js'

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
const ALLOWED_BODY_TYPES = new Set(['json', 'text', 'form'])

/**
 * Parse headers from various input formats:
 * - KV array: [{name: 'Content-Type', value: 'application/json'}, ...]
 * - JSON string: '{"Content-Type":"application/json"}'
 * - Object: { 'Content-Type': 'application/json' }
 */
function parseHeaders(value: unknown): Record<string, string> | null {
  if (!value) return {}

  // KV array format: [{name, value}, ...]
  if (Array.isArray(value)) {
    const headers: Record<string, string> = {}
    for (const item of value) {
      if (!item || typeof item !== 'object') continue
      const key = (item as any).name
      if (!key || typeof key !== 'string' || !key.trim()) return null
      headers[key.trim()] = String((item as any).value ?? '')
    }
    return headers
  }

  // String or object format
  const raw =
    typeof value === 'string'
      ? safeJsonParse(value, null, 'workflow.http.headers')
      : value
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const headers: Record<string, string> = {}
  for (const [key, val] of Object.entries(raw)) {
    if (!key.trim()) return null
    headers[key] = String(val)
  }
  return headers
}

/**
 * Append query params from KV array to URL
 */
function appendQueryParams(url: string, queryParams: unknown): string {
  if (!queryParams || !Array.isArray(queryParams) || queryParams.length === 0) {
    return url
  }
  const params = new URLSearchParams()
  for (const item of queryParams) {
    if (item?.name) {
      params.append(item.name, String(item.value ?? ''))
    }
  }
  const qs = params.toString()
  if (!qs) return url
  const separator = url.includes('?') ? '&' : '?'
  return `${url}${separator}${qs}`
}

/**
 * Parse form params from KV array or JSON body string
 */
function parseFormParams(
  formParams: unknown,
  body: unknown
): [URLSearchParams, boolean] {
  // New format: use formParams array directly
  if (Array.isArray(formParams) && formParams.length > 0) {
    const params = new URLSearchParams()
    for (const p of formParams) {
      if (p?.name) {
        params.append(p.name, String(p.value ?? ''))
      }
    }
    return [params, true]
  }
  // Fallback: old format, parse body as JSON object
  const raw =
    typeof body === 'string'
      ? safeJsonParse(body as string, null, 'workflow.http.form')
      : body
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return [new URLSearchParams(), false]
  }
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(raw)) {
    params.append(key, String(value))
  }
  return [params, true]
}

function buildRequestBody(input: {
  body: unknown
  bodyType?: string
  method: string
  headers: Record<string, string>
  formParams?: Array<{ name: string; value: string }>
}): any {
  if (input.method === 'GET' || input.body === undefined || input.body === '') {
    return undefined
  }
  const bodyType = ALLOWED_BODY_TYPES.has(input.bodyType || '')
    ? input.bodyType
    : 'json'
  if (bodyType === 'text') return String(input.body)
  if (bodyType === 'form') {
    const [form, ok] = parseFormParams(input.formParams, input.body)
    if (!ok) return String(input.body)
    input.headers['Content-Type'] =
      input.headers['Content-Type'] || 'application/x-www-form-urlencoded'
    return form
  }
  // JSON
  const raw =
    typeof input.body === 'string'
      ? safeJsonParse(input.body, input.body, 'workflow.http.body')
      : input.body
  input.headers['Content-Type'] =
    input.headers['Content-Type'] || 'application/json'
  return JSON.stringify(raw)
}

export default {
  async check(node: WorkflowNode, lang?: 'zh-CN' | 'en-US'): Promise<void> {
    const {
      url,
      method = 'GET',
      headers,
      bodyType = 'json',
    } = node.properties.data || {}
    if (!url) {
      throw new Error(wtl(lang, 'WfUrlRequired'))
    }
    if (!ALLOWED_METHODS.has(String(method).toUpperCase())) {
      throw new Error(wtl(lang, 'wfHttpMethodInvalid', String(method)))
    }
    if (parseHeaders(headers) === null) {
      throw new Error(wtl(lang, 'WfHeadersInvalidJson'))
    }
    if (!ALLOWED_BODY_TYPES.has(String(bodyType))) {
      throw new Error(wtl(lang, 'wfHttpBodyTypeInvalid', String(bodyType)))
    }
  },

  async run(
    _controller: NodeRunController,
    param: NodeRunParam,
    ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    const {
      url,
      method = 'GET',
      headers,
      body,
      bodyType,
      queryParams,
      formParams,
    } = param.node.properties.data || {}
    if (!url) {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'WfUrlRequired'),
        runOutputs: {},
      }
    }

    const normalizedMethod = String(method).toUpperCase()
    if (!ALLOWED_METHODS.has(normalizedMethod)) {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'wfHttpMethodInvalid', String(method)),
        runOutputs: {},
      }
    }
    if (!ALLOWED_BODY_TYPES.has(String(bodyType || 'json'))) {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'wfHttpBodyTypeInvalid', String(bodyType)),
        runOutputs: {},
      }
    }

    const parsedHeaders = parseHeaders(headers)
    if (parsedHeaders === null) {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'WfHeadersInvalidJson'),
        runOutputs: {},
      }
    }

    // Append query params to URL
    const finalUrl = appendQueryParams(url, queryParams)

    const requestBody = buildRequestBody({
      body,
      bodyType,
      method: normalizedMethod,
      headers: parsedHeaders,
      formParams: formParams as
        | Array<{ name: string; value: string }>
        | undefined,
    })
    const resp = await fetch(finalUrl, {
      method: normalizedMethod,
      headers: { 'User-Agent': getUserAgent(), ...parsedHeaders },
      body: requestBody,
    })

    let responseData: any
    const contentType = resp.headers.get('content-type') || ''
    if (contentType.includes('application/json')) {
      responseData = await resp.json()
    } else {
      responseData = await resp.text()
    }

    const statusCode = resp.status
    if (!resp.ok) {
      return {
        status: 'error',
        statusMsg: `HTTP ${statusCode}`,
        runOutputs: {
          Body: responseData,
          Status: statusCode,
        },
      }
    }

    return {
      status: 'success',
      statusMsg: wt(ctx, 'WfExecuteSuccess'),
      runOutputs: {
        Body: responseData,
        Status: statusCode,
      },
      runData: { statusCode },
    }
  },
} satisfies WorkflowSchedule
