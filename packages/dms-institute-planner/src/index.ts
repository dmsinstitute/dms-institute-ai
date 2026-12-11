/**
 * DMS Planner Cordis plugin: full query/edit surface for the Planner HTTP API.
 *
 * Tools:
 * - planner_discover / planner_request / planner_resource — full REST coverage
 * - planner_* convenience tools from the MCP catalog (create_task, …)
 * - planner_status — health
 *
 * @module @dms-institute/dsh-planner
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import {
  assertSupportedJsonSchema,
  type JsonSchemaNode,
} from '@deepseek-ai/dsh-tools'
import {
  callMcpTool,
  fillPath,
  plannerHttp,
} from './client.ts'

export const name = 'dms-institute-planner'
export const inject = ['systemPrompt', 'tools']

/** Plugin configuration (cordis.yml / patch `config`). */
export const Config = z.object({
  /** Planner API base URL (no trailing slash). */
  apiUrl: z.string().default('http://127.0.0.1:8787'),
  /** X-User-Id sent to the API. */
  userId: z.string().default('user_dev_local'),
  /** Reject plugin activation when the API is unreachable at boot. */
  failOnStartupError: z.boolean().default(false),
  /** Model-facing tool name prefix (DeepSeek name charset). */
  toolPrefix: z.string().default('planner_'),
  /** Register MCP convenience tools (create_task, list_tasks, …). */
  includeConvenienceTools: z.boolean().default(true),
})
export type Config = z.infer<typeof Config>

type CatalogTool = {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

type CatalogFile = {
  instructions?: string
  tools: CatalogTool[]
}

type SurfaceEndpoint = {
  method: string
  path: string
  action: string
  readOnly: boolean
  query?: string[]
  body?: string[]
  description: string
}

type SurfaceDomain = {
  id: string
  label: string
  endpoints: SurfaceEndpoint[]
}

type SurfaceFile = {
  version: number
  base: string
  auth: string
  domains: SurfaceDomain[]
}

const PACKAGE_ROOT = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(PACKAGE_ROOT, '../../..')

const embeddedCatalog = JSON.parse(
  readFileSync(join(PACKAGE_ROOT, 'catalog.json'), 'utf8'),
) as CatalogFile

const surface = JSON.parse(
  readFileSync(join(PACKAGE_ROOT, 'surface.json'), 'utf8'),
) as SurfaceFile

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PATCH', 'PUT', 'DELETE'])

/**
 * Load the planner system-prompt section from `prompts/planner.md`.
 * @returns trimmed markdown
 */
function loadPlannerPrompt(): string {
  return readFileSync(join(REPO_ROOT, 'prompts', 'planner.md'), 'utf8').trim()
}

/**
 * Normalize an MCP-style input schema to a dsh-supported parameters object.
 * @param inputSchema - Planner MCP inputSchema
 * @returns parameters node for ToolDefinition
 */
function toParameters(inputSchema: Record<string, unknown>): JsonSchemaNode {
  const candidate = inputSchema as JsonSchemaNode
  try {
    assertSupportedJsonSchema(candidate)
    return candidate
  } catch {
    return { type: 'object', additionalProperties: true }
  }
}

/**
 * Render a canonical JSON tool result as model-facing text.
 * @param value - canonical value
 * @returns content blocks
 */
function renderJson(_args: unknown, value: unknown) {
  return [{
    type: 'text' as const,
    text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  }]
}

/**
 * Wrap non-object results so output.schema (object) validates.
 * @param value - API payload
 * @returns object value
 */
function asObject(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return { result: value }
}

/**
 * Find a surface endpoint by domain + action.
 * @param domainId - domain id
 * @param action - action name
 * @returns endpoint
 */
function findEndpoint(domainId: string, action: string): SurfaceEndpoint {
  const domain = surface.domains.find((d) => d.id === domainId)
  if (!domain) {
    const known = surface.domains.map((d) => d.id).join(', ')
    throw new Error(`Unknown domain "${domainId}". Known: ${known}`)
  }
  const endpoint = domain.endpoints.find((e) => e.action === action)
  if (!endpoint) {
    const known = domain.endpoints.map((e) => e.action).join(', ')
    throw new Error(
      `Unknown action "${action}" for domain "${domainId}". Known: ${known}`,
    )
  }
  return endpoint
}

/**
 * Register Planner prompt + full query/edit tool surface.
 * @param ctx - Cordis context
 * @param config - validated plugin config
 */
export async function apply(ctx: Context, config: Config) {
  const apiUrl = config.apiUrl
  const userId = config.userId
  const prefix = config.toolPrefix

  ctx.systemPrompt.section({
    name: 'dms:planner',
    order: 30,
    text: loadPlannerPrompt(),
  })

  // Soft connectivity check at boot.
  let apiUp = false
  try {
    const health = await plannerHttp(apiUrl, userId, 'GET', '/health', {
      signal: AbortSignal.timeout(5000),
    })
    apiUp = health.ok
  } catch {
    apiUp = false
  }
  if (!apiUp) {
    ctx.logger.warn(
      `dms-institute-planner: API at ${apiUrl} not reachable yet; tools will retry on call`,
    )
    if (config.failOnStartupError) {
      throw new Error(
        `dms-institute-planner: Planner API unreachable at ${apiUrl}`,
      )
    }
  }

  let convenienceTools = embeddedCatalog.tools
  if (config.includeConvenienceTools && apiUp) {
    try {
      const live = await plannerHttp(apiUrl, userId, 'GET', '/api/mcp/tools', {
        signal: AbortSignal.timeout(5000),
      })
      const data = live.data as { tools?: CatalogTool[] }
      if (Array.isArray(data.tools) && data.tools.length > 0) {
        convenienceTools = data.tools
      }
    } catch {
      // keep embedded
    }
  }

  const disposers: Array<() => void> = []
  ctx.effect(() => () => {
    for (const dispose of disposers.splice(0)) dispose()
  })

  const toolCount = {
    convenience: 0,
    meta: 0,
  }

  // ── Meta: status ──────────────────────────────────────────────────────────
  disposers.push(ctx.tools.register({
    name: `${prefix}status`,
    description:
      'Check DMS Planner API health and report how many harness tools are registered.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: renderJson,
    },
    async execute(_args, exec) {
      const base = apiUrl.replace(/\/$/, '')
      try {
        const health = await plannerHttp(base, userId, 'GET', '/health', {
          signal: exec.signal,
        })
        return {
          ok: true,
          apiUrl: base,
          userId,
          domains: surface.domains.map((d) => d.id),
          endpointCount: surface.domains.reduce((n, d) => n + d.endpoints.length, 0),
          convenienceToolCount: toolCount.convenience,
          health: health.data,
        }
      } catch (err) {
        return {
          ok: false,
          apiUrl: base,
          userId,
          detail:
            `${err instanceof Error ? err.message : String(err)}. Start API: npm run dev:api (Planner repo).`,
        }
      }
    },
  }))
  toolCount.meta += 1

  // ── Meta: discover ────────────────────────────────────────────────────────
  disposers.push(ctx.tools.register({
    name: `${prefix}discover`,
    description:
      'List every DMS Planner domain and REST endpoint the harness can call. '
      + 'Filter with domain (e.g. tasks, notes, flashcards). Use planner_resource or planner_request to invoke.',
    parameters: toParameters({
      type: 'object',
      properties: {
        domain: {
          type: 'string',
          description: `Optional domain id: ${surface.domains.map((d) => d.id).join(', ')}`,
        },
        readOnly: {
          type: 'boolean',
          description: 'If true, only return read endpoints',
        },
      },
      additionalProperties: false,
    }),
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: renderJson,
    },
    async execute(args) {
      const a = (args ?? {}) as { domain?: string; readOnly?: boolean }
      let domains = surface.domains
      if (a.domain) {
        domains = domains.filter((d) => d.id === a.domain)
        if (domains.length === 0) {
          throw new Error(
            `Unknown domain "${a.domain}". Known: ${surface.domains.map((d) => d.id).join(', ')}`,
          )
        }
      }
      return {
        auth: surface.auth,
        howToCall: {
          structured: `${prefix}resource({ domain, action, id?, ids?, query?, body? })`,
          raw: `${prefix}request({ method, path, query?, body? })`,
          convenience: `${prefix}<mcp_tool_name> e.g. ${prefix}create_task`,
        },
        domains: domains.map((d) => ({
          id: d.id,
          label: d.label,
          endpoints: d.endpoints
            .filter((e) => (a.readOnly ? e.readOnly : true))
            .map((e) => ({
              action: e.action,
              method: e.method,
              path: e.path,
              readOnly: e.readOnly,
              query: e.query ?? [],
              body: e.body ?? [],
              description: e.description,
            })),
        })),
      }
    },
  }))
  toolCount.meta += 1

  // ── Meta: request (raw REST) ──────────────────────────────────────────────
  disposers.push(ctx.tools.register({
    name: `${prefix}request`,
    description:
      'Call ANY DMS Planner HTTP endpoint. path must start with /api/ (or /health, /auth/me). '
      + 'Prefer planner_resource when the domain/action is known; use this for full control. '
      + 'Example: { "method":"GET", "path":"/api/tasks", "query":{ "list":"today" } }',
    parameters: toParameters({
      type: 'object',
      properties: {
        method: {
          type: 'string',
          description: 'GET | POST | PATCH | PUT | DELETE',
        },
        path: {
          type: 'string',
          description: 'Absolute API path, e.g. /api/notes/{id} already filled',
        },
        query: {
          type: 'object',
          additionalProperties: true,
          description: 'Optional query string map',
        },
        body: {
          type: 'object',
          additionalProperties: true,
          description: 'Optional JSON body for POST/PATCH/PUT',
        },
      },
      required: ['method', 'path'],
      additionalProperties: false,
    }),
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: renderJson,
    },
    async execute(args, exec) {
      const a = args as {
        method: string
        path: string
        query?: Record<string, string | number | boolean | null | undefined>
        body?: unknown
      }
      const method = String(a.method || '').toUpperCase()
      if (!ALLOWED_METHODS.has(method)) {
        throw new Error(`Unsupported method ${method}`)
      }
      const result = await plannerHttp(apiUrl, userId, method, a.path, {
        query: a.query,
        body: a.body,
        signal: exec.signal,
      })
      return asObject({
        status: result.status,
        method: result.method,
        path: result.path,
        data: result.data,
      })
    },
  }))
  toolCount.meta += 1

  // ── Meta: resource (structured CRUD) ──────────────────────────────────────
  disposers.push(ctx.tools.register({
    name: `${prefix}resource`,
    description:
      'Structured access to any Planner domain. Pass domain + action from planner_discover. '
      + 'Fill path ids via id (for {id}) and/or ids map (for {tagId}, {token}, …). '
      + 'Example: { "domain":"tasks", "action":"list", "query":{ "list":"inbox" } } '
      + 'or { "domain":"notes", "action":"get", "id":"note_…" }.',
    parameters: toParameters({
      type: 'object',
      properties: {
        domain: {
          type: 'string',
          description: `One of: ${surface.domains.map((d) => d.id).join(', ')}`,
        },
        action: {
          type: 'string',
          description: 'Action name from planner_discover for that domain',
        },
        id: {
          type: 'string',
          description: 'Primary path id for templates with {id}',
        },
        ids: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Extra path params: tagId, taskId, token, …',
        },
        query: {
          type: 'object',
          additionalProperties: true,
          description: 'Query string map',
        },
        body: {
          type: 'object',
          additionalProperties: true,
          description: 'JSON body for mutating actions',
        },
      },
      required: ['domain', 'action'],
      additionalProperties: false,
    }),
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: renderJson,
    },
    async execute(args, exec) {
      const a = args as {
        domain: string
        action: string
        id?: string
        ids?: Record<string, string>
        query?: Record<string, string | number | boolean | null | undefined>
        body?: unknown
      }
      const endpoint = findEndpoint(a.domain, a.action)
      const pathIds: Record<string, string> = { ...(a.ids ?? {}) }
      if (a.id) pathIds.id = a.id
      const path = fillPath(endpoint.path, pathIds)
      const result = await plannerHttp(apiUrl, userId, endpoint.method, path, {
        query: a.query,
        body: a.body,
        signal: exec.signal,
      })
      return asObject({
        domain: a.domain,
        action: a.action,
        method: result.method,
        path: result.path,
        status: result.status,
        data: result.data,
      })
    },
  }))
  toolCount.meta += 1

  // ── Meta: search shortcut ─────────────────────────────────────────────────
  disposers.push(ctx.tools.register({
    name: `${prefix}search`,
    description:
      'Unified Planner search across projects, tasks, notes, folders, events, and planning blocks. Required: q.',
    parameters: toParameters({
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Search query', minLength: 1 },
      },
      required: ['q'],
      additionalProperties: false,
    }),
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: renderJson,
    },
    async execute(args, exec) {
      const a = args as { q: string }
      const result = await plannerHttp(apiUrl, userId, 'GET', '/api/search', {
        query: { q: a.q },
        signal: exec.signal,
      })
      return asObject(result.data)
    },
  }))
  toolCount.meta += 1

  // ── Convenience MCP tools ─────────────────────────────────────────────────
  if (config.includeConvenienceTools) {
    for (const tool of convenienceTools) {
      const wireName = tool.name
      const publicName = `${prefix}${wireName}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64)
      disposers.push(ctx.tools.register({
        name: publicName,
        description: tool.description,
        parameters: toParameters(tool.inputSchema),
        output: {
          schema: { type: 'object', additionalProperties: true },
          render: renderJson,
        },
        async execute(args, exec) {
          const result = await callMcpTool(
            apiUrl,
            userId,
            wireName,
            (args ?? {}) as Record<string, unknown>,
            exec.signal,
          )
          return asObject(result)
        },
      }))
      toolCount.convenience += 1
    }
  }

  ctx.logger.info(
    `dms-institute-planner: registered ${toolCount.meta} meta + ${toolCount.convenience} convenience tools `
    + `(${surface.domains.length} domains / ${surface.domains.reduce((n, d) => n + d.endpoints.length, 0)} endpoints)`,
  )
}
