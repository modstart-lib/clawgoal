import { getUserAgent } from '../../../../../backend/src/utils/utils.js'

export type McpAuthorization = {
  type?: 'none' | 'bearer' | 'basic' | 'custom'
  token?: string
  username?: string
  password?: string
  headerName?: string
  headerValue?: string
  extraHeaders?: string
}

export function buildMcpHeaders(authorization?: McpAuthorization | string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': getUserAgent(),
  }
  // Support both old string format ("Bearer xxx") and new object format ({ type, token })
  let auth: McpAuthorization = {}
  if (typeof authorization === 'string') {
    const s = String(authorization).trim()
    if (s.startsWith('Bearer ')) {
      auth = { type: 'bearer', token: s.slice(7) }
    } else if (s.startsWith('Basic ')) {
      auth = { type: 'basic' }
    } else if (s) {
      auth = { type: 'custom', headerName: 'Authorization', headerValue: s }
    }
  } else if (authorization && typeof authorization === 'object') {
    auth = authorization
  }
  if (auth.type === 'bearer' && auth.token) {
    headers.Authorization = `Bearer ${auth.token}`
  } else if (auth.type === 'basic' && (auth.username || auth.password)) {
    const raw = `${auth.username ?? ''}:${auth.password ?? ''}`
    headers.Authorization = `Basic ${Buffer.from(raw).toString('base64')}`
  } else if (auth.type === 'custom' && auth.headerName && auth.headerValue) {
    headers[String(auth.headerName)] = String(auth.headerValue)
  }
  for (const line of String(auth.extraHeaders ?? '').split('\n')) {
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    const value = line.slice(idx + 1).trim()
    if (key && value) headers[key] = value
  }
  return headers
}

export async function listMcpTools(input: {
  serverUrl: string
  authorization?: McpAuthorization
}) {
  const serverUrl = String(input.serverUrl || '').trim()
  if (serverUrl.startsWith('data:application/json,')) {
    const payload = serverUrl.slice('data:application/json,'.length)
    const json = JSON.parse(decodeURIComponent(payload))
    return json?.result?.tools || json?.tools || []
  }
  const resp = await fetch(serverUrl, {
    method: 'POST',
    headers: buildMcpHeaders(input.authorization),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {},
    }),
  })
  const json: any = await resp.json()
  return json?.result?.tools || []
}
