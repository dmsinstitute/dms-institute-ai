/**
 * HTTP client for the DMS Planner API.
 *
 * @module @dms-institute/dsh-planner/client
 */

export type PlannerHttpResult = {
  ok: boolean
  status: number
  path: string
  method: string
  data: unknown
}

/**
 * Perform an authenticated JSON request against the Planner API.
 * @param apiUrl - base URL (no trailing slash required)
 * @param userId - X-User-Id
 * @param method - HTTP method
 * @param path - absolute path starting with `/api` or `/health` or `/auth`
 * @param options - query, JSON body, abort signal
 * @returns status + parsed JSON (or text fallback)
 */
export async function plannerHttp(
  apiUrl: string,
  userId: string,
  method: string,
  path: string,
  options: {
    query?: Record<string, string | number | boolean | null | undefined>
    body?: unknown
    signal?: AbortSignal
  } = {},
): Promise<PlannerHttpResult> {
  const base = apiUrl.replace(/\/$/, '')
  const normalized = normalizeApiPath(path)
  const url = new URL(`${base}${normalized}`)
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value === undefined || value === null || value === '') continue
      url.searchParams.set(key, String(value))
    }
  }

  const headers: Record<string, string> = {
    'X-User-Id': userId,
    Accept: 'application/json',
  }
  const init: RequestInit = {
    method: method.toUpperCase(),
    headers,
    signal: options.signal,
  }
  if (options.body !== undefined && method.toUpperCase() !== 'GET' && method.toUpperCase() !== 'HEAD') {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }

  let res: Response
  try {
    res = await fetch(url, init)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(
      `DMS Planner API unreachable at ${base} (${msg}). Start it with \`npm run dev:api\` in the Planner repo, then retry.`,
    )
  }

  const text = await res.text()
  let data: unknown = text
  if (text) {
    try {
      data = JSON.parse(text) as unknown
    } catch {
      data = text
    }
  } else {
    data = null
  }

  if (!res.ok) {
    const detail = typeof data === 'string' ? data : JSON.stringify(data)
    throw new Error(
      `DMS Planner ${method.toUpperCase()} ${normalized} failed (${res.status}): ${detail || res.statusText}`,
    )
  }

  return {
    ok: true,
    status: res.status,
    path: normalized,
    method: method.toUpperCase(),
    data,
  }
}

/**
 * Call the MCP shim `POST /api/mcp/call`.
 * @param apiUrl - base URL
 * @param userId - X-User-Id
 * @param tool - MCP tool name
 * @param args - tool arguments
 * @param signal - abort signal
 * @returns MCP `result` payload
 */
export async function callMcpTool(
  apiUrl: string,
  userId: string,
  tool: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const result = await plannerHttp(apiUrl, userId, 'POST', '/api/mcp/call', {
    body: { tool, arguments: args },
    signal,
  })
  const body = result.data as { result?: unknown }
  return body?.result ?? result.data
}

/**
 * Normalize and validate an API path.
 * @param path - caller path
 * @returns path starting with `/`
 */
export function normalizeApiPath(path: string): string {
  let p = path.trim()
  if (!p.startsWith('/')) p = `/${p}`
  if (p.includes('..')) {
    throw new Error('Path must not contain ".."')
  }
  if (
    p !== '/health'
    && !p.startsWith('/api/')
    && p !== '/api'
    && !p.startsWith('/auth/')
    && p !== '/auth/me'
  ) {
    throw new Error(
      `Path must start with /api/ (or be /health or /auth/me). Got: ${p}`,
    )
  }
  // Disallow browser OAuth redirects from the agent.
  if (p.startsWith('/auth/google') && p !== '/auth/google/status') {
    throw new Error('Browser OAuth paths are not callable from the harness; use /auth/google/status or integrations.')
  }
  return p
}

/**
 * Expand a surface path template with ids.
 * @param template - e.g. `/api/tasks/{id}`
 * @param ids - named path params
 * @returns concrete path
 */
export function fillPath(
  template: string,
  ids: Record<string, string> = {},
): string {
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (_m, key: string) => {
    const value = ids[key] ?? ids.id
    if (!value) {
      throw new Error(`Missing path id for {${key}} in ${template}`)
    }
    return encodeURIComponent(value)
  })
}
