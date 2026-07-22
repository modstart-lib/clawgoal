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
const DEFAULT_INTERVAL = 3000
const DEFAULT_MAX_RETRIES = 30

/**
 * Parse headers from various input formats.
 */
function parseHeaders(value: unknown): Record<string, string> | null {
  if (!value) return {}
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

function parseFormParams(
  formParams: unknown,
  body: unknown
): [URLSearchParams, boolean] {
  if (Array.isArray(formParams) && formParams.length > 0) {
    const params = new URLSearchParams()
    for (const p of formParams) {
      if (p?.name) {
        params.append(p.name, String(p.value ?? ''))
      }
    }
    return [params, true]
  }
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
  const raw =
    typeof input.body === 'string'
      ? safeJsonParse(input.body, input.body, 'workflow.http.body')
      : input.body
  input.headers['Content-Type'] =
    input.headers['Content-Type'] || 'application/json'
  return JSON.stringify(raw)
}

/**
 * Execute a single HTTP request and return parsed response.
 */
async function executeHttp(data: Record<string, any>): Promise<{
  ok: boolean
  body: any
  status: number
  headers: Record<string, string>
  error?: string
}> {
  const {
    url,
    method = 'GET',
    headers,
    body,
    bodyType,
    queryParams,
    formParams,
  } = data
  if (!url) {
    return {
      ok: false,
      body: null,
      status: 0,
      headers: {},
      error: 'URL is required',
    }
  }

  const normalizedMethod = String(method).toUpperCase()
  if (!ALLOWED_METHODS.has(normalizedMethod)) {
    return {
      ok: false,
      body: null,
      status: 0,
      headers: {},
      error: `Unsupported HTTP method: ${method}`,
    }
  }

  const parsedHeaders = parseHeaders(headers)
  if (parsedHeaders === null) {
    return {
      ok: false,
      body: null,
      status: 0,
      headers: {},
      error: 'Invalid headers format',
    }
  }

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

  try {
    const resp = await fetch(finalUrl, {
      method: normalizedMethod,
      headers: { 'User-Agent': getUserAgent(), ...parsedHeaders },
      body: requestBody,
    })

    const contentType = resp.headers.get('content-type') || ''
    let responseData: any
    if (contentType.includes('application/json')) {
      responseData = await resp.json()
    } else {
      responseData = await resp.text()
    }

    const responseHeaders: Record<string, string> = {}
    resp.headers.forEach((value, key) => {
      responseHeaders[key] = value
    })

    return {
      ok: resp.ok,
      body: responseData,
      status: resp.status,
      headers: responseHeaders,
    }
  } catch (err) {
    return { ok: false, body: null, status: 0, headers: {}, error: String(err) }
  }
}

/**
 * Evaluate JS condition code against the polling response context.
 * Supports:
 *   - Expression: `ctx.body.status === 'done'`
 *   - Function:   `function(ctx) { return ctx.body.status === 'done'; }`
 *   - Async function: `async function(ctx) { return ...; }`
 */
async function evaluateCondition(
  code: string,
  ctx: Record<string, any>
): Promise<boolean> {
  if (!code || !code.trim()) {
    // No condition means any successful response is considered done
    return true
  }
  const trimmed = code.trim()
  let fn: (...args: any[]) => any
  if (trimmed.startsWith('function') || trimmed.startsWith('async function')) {
    fn = new Function('ctx', `return (${trimmed})(ctx);`)
  } else {
    fn = new Function('ctx', `return (${code});`)
  }
  const result = fn(ctx)
  return result instanceof Promise ? await result : result
}

export default {
  async check(node: WorkflowNode, lang?: 'zh-CN' | 'en-US'): Promise<void> {
    const {
      url,
      method = 'GET',
      headers,
      bodyType = 'json',
      interval,
      maxRetries,
      conditionCode,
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
    const intervalMs = Number(interval ?? DEFAULT_INTERVAL)
    if (
      !Number.isFinite(intervalMs) ||
      intervalMs < 100 ||
      intervalMs > 60000
    ) {
      throw new Error(wtl(lang, 'wfPollingIntervalInvalid'))
    }
    const retries = Number(maxRetries ?? DEFAULT_MAX_RETRIES)
    if (!Number.isFinite(retries) || retries < 1 || retries > 300) {
      throw new Error(wtl(lang, 'wfPollingMaxRetriesInvalid'))
    }
    if (!conditionCode || !conditionCode.trim()) {
      throw new Error(wtl(lang, 'wfPollingConditionRequired'))
    }
  },

  async run(
    controller: NodeRunController,
    param: NodeRunParam,
    ctx: WorkflowExecuteContext
  ): Promise<NodeRunResult> {
    const data = param.node.properties.data || {}
    const {
      url,
      method = 'GET',
      headers,
      body,
      bodyType,
      queryParams,
      formParams,
    } = data
    if (!url) {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'WfUrlRequired'),
        runOutputs: {},
      }
    }

    const intervalMs = Number(data.interval ?? DEFAULT_INTERVAL)
    const maxRetries = Number(data.maxRetries ?? DEFAULT_MAX_RETRIES)
    const conditionCode = data.conditionCode || ''

    if (!Number.isFinite(intervalMs) || intervalMs < 100) {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'wfPollingIntervalInvalid'),
        runOutputs: {},
      }
    }
    if (!Number.isFinite(maxRetries) || maxRetries < 1) {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'wfPollingMaxRetriesInvalid'),
        runOutputs: {},
      }
    }
    if (!conditionCode.trim()) {
      return {
        status: 'error',
        statusMsg: wt(ctx, 'wfPollingConditionRequired'),
        runOutputs: {},
      }
    }

    const allResponses: any[] = []

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const result = await executeHttp({
        url,
        method,
        headers,
        body,
        bodyType,
        queryParams,
        formParams,
      })

      allResponses.push({
        attempt,
        ok: result.ok,
        status: result.status,
        body: result.body,
        error: result.error,
      })

      // Update run data for real-time progress
      controller.updateNodeData(
        param.node.id,
        {
          runData: {
            attempt,
            maxRetries,
            lastStatus: result.status,
            lastBody:
              typeof result.body === 'object'
                ? result.body
                : String(result.body).slice(0, 500),
            lastError: result.error,
            allResponses: allResponses.slice(-10), // keep last 10 for context
          },
        },
        true
      )

      if (result.error) {
        // Network error - continue polling
        if (attempt < maxRetries) {
          await new Promise<void>((resolve) => setTimeout(resolve, intervalMs))
          continue
        }
        return {
          status: 'error',
          statusMsg: `${wt(ctx, 'wfPollingFailed')}: ${result.error}`,
          runOutputs: {
            Body: null,
            Status: 0,
            Attempts: attempt,
            LastResponse: result,
          },
          runData: { error: result.error, attempt, maxRetries },
        }
      }

      // Evaluate condition
      try {
        const conditionCtx = {
          body: result.body,
          status: result.status,
          headers: result.headers,
          attempt,
        }
        const satisfied = await evaluateCondition(conditionCode, conditionCtx)

        if (satisfied) {
          return {
            status: 'success',
            statusMsg: `${wt(ctx, 'wfPollingSuccess')} (${attempt}/${maxRetries})`,
            runOutputs: {
              Body: result.body,
              Status: result.status,
              Attempts: attempt,
            },
            runData: { attempt, maxRetries, successAtAttempt: attempt },
          }
        }
      } catch (err) {
        return {
          status: 'error',
          statusMsg: `${wt(ctx, 'wfPollingConditionError')}: ${(err as Error).message}`,
          runOutputs: {
            Body: result.body,
            Status: result.status,
            Attempts: attempt,
          },
          runData: { conditionError: String(err), attempt },
        }
      }

      // Not done yet - wait and retry
      if (attempt < maxRetries) {
        await new Promise<void>((resolve) => setTimeout(resolve, intervalMs))
      }
    }

    // Max retries exceeded
    return {
      status: 'error',
      statusMsg: `${wt(ctx, 'wfPollingMaxRetriesReached')} (${maxRetries})`,
      runOutputs: {
        Body: allResponses[allResponses.length - 1]?.body ?? null,
        Status: allResponses[allResponses.length - 1]?.status ?? 0,
        Attempts: maxRetries,
      },
      runData: { attempt: maxRetries, maxRetries, allResponses },
    }
  },
} satisfies WorkflowSchedule
