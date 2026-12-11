/**
 * Agent-scoped strict two-way FEL gate:
 * 1. Restricts visible tools to FEL / FEEL.
 * 2. Intercepts user messages (`agent/pre-step`) and rejects non-FEL input with
 *    exact FEL compiler errors + ambiguity diagnostics (unbound pronouns, vague
 *    words, undefined terms, missing quantifiers/operators/periods).
 * 3. Intercepts assistant replies (`agent/turn-stopping`) and steers non-FEL
 *    output back into strictly valid FEL (up to `maxAssistantRetries`).
 *
 * Must run inside an agent preset (scoped ctx). Never throws during mount.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { boundContextSummary, createUserMessage, type ContentBlock, type UserMessage } from '@deepseek-ai/dsh-llm'
import z from '@deepseek-ai/schemastery'

export const name = 'dms-institute-fel-gate'
export const inject = ['tools', 'systemPrompt']

/** Default global tool names when config.allow is empty. */
export const DEFAULT_ALLOW = [
  'fel_status',
  'fel_schema',
  'fel_snapshot',
  'fel_concept',
  'fel_check',
  'fel_commit',
  'fel_propose',
  'feel_status',
  'feel_schema',
  'feel_check',
  'feel_compile',
  'feel_to_fel',
  'feel_commit_to_fel',
  'feel_predict',
] as const

export const Config = z.object({
  /** Global tools that remain visible; everything else is masked. */
  allow: z.array(z.string()).default([...DEFAULT_ALLOW]),
  /** Enforce strictly FEL-only messages on BOTH user input and assistant replies. */
  enforceFelOnly: z.boolean().default(true),
  /** Optional path to World_Model/tools/fel_response.py (auto-discovered if empty). */
  felResponseScript: z.string().default(''),
  /** Optional path to a WMFS world-model folder (auto-discovered if empty). */
  worldModelPath: z.string().default(''),
  /** Python binary to run fel_response.py. */
  python: z.string().default('python3'),
  /** Maximum assistant steering retries per turn before failing closed. */
  maxAssistantRetries: z.number().default(3),
})
export type Config = z.infer<typeof Config>

export interface FelValidationResult {
  ok: boolean
  role?: string
  errors?: unknown[]
  ambiguities?: Array<{
    kind: string
    token: string
    reason: string
    suggestion: string
    statement?: number
  }>
  feedback?: string
  examples?: unknown[]
  skipped?: boolean
}

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(THIS_DIR, '../..')

function resolveFirstExisting(candidates: string[]): string | null {
  for (const c of candidates) {
    if (c && existsSync(c)) return c
  }
  return null
}

/** Resolve fel_response.py and the target world-model directory without hardcoded user paths. */
export function resolveValidatorPaths(config: Partial<Config> = {}): {
  scriptPath: string | null
  worldModelPath: string | null
} {
  const envScript = process.env.FEL_RESPONSE_PY ?? ''
  const envWmRoot = process.env.WORLD_MODEL_ROOT ?? ''
  const envWmPath = process.env.FEL_WM_PATH ?? ''

  const scriptPath = resolveFirstExisting([
    config.felResponseScript ?? '',
    envScript,
    envWmRoot ? resolve(envWmRoot, 'tools/fel_response.py') : '',
    resolve(REPO_ROOT, '../world-model/tools/fel_response.py'),
    resolve(REPO_ROOT, '../World_Model/tools/fel_response.py'),
  ])

  const wmBase = scriptPath ? resolve(dirname(scriptPath), '..') : ''
  const worldModelPath = resolveFirstExisting([
    config.worldModelPath ?? '',
    envWmPath,
    wmBase ? resolve(wmBase, 'OpenScience_WM') : '',
    wmBase ? resolve(wmBase, 'examples/battery') : '',
    resolve(REPO_ROOT, '../world-model/OpenScience_WM'),
    resolve(REPO_ROOT, '../World_Model/OpenScience_WM'),
  ])

  return { scriptPath, worldModelPath }
}

/** Run fel_response.py on one user or assistant message. */
export async function validateFelText(opts: {
  role: 'user' | 'assistant'
  text: string
  scriptPath: string
  worldModelPath: string
  python?: string
  signal?: AbortSignal
}): Promise<FelValidationResult> {
  const python = opts.python || 'python3'
  const payload = JSON.stringify({
    worldModelPath: opts.worldModelPath,
    operation: opts.role,
    text: opts.text,
  })

  return await new Promise<FelValidationResult>((resolvePromise) => {
    const child = spawn(python, [opts.scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      signal: opts.signal,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer | string) => {
      stdout += String(chunk)
    })
    child.stderr.on('data', (chunk: Buffer | string) => {
      stderr += String(chunk)
    })
    child.on('error', (err) => {
      resolvePromise({
        ok: false,
        role: opts.role,
        errors: [err.message],
        feedback: `FEL validator failed to start: ${err.message}`,
      })
    })
    child.on('close', () => {
      try {
        const parsed = JSON.parse(stdout.trim()) as FelValidationResult
        resolvePromise(parsed)
      } catch {
        const msg = stderr.trim() || stdout.trim() || 'empty validator output'
        resolvePromise({
          ok: false,
          role: opts.role,
          errors: [msg],
          feedback: `FEL validator returned invalid output: ${msg}`,
        })
      }
    })
    child.stdin.end(payload)
  })
}

function extractText(blocks: readonly ContentBlock[]): string {
  const parts: string[] = []
  for (const b of blocks) {
    if (b && typeof b === 'object' && 'type' in b && b.type === 'text' && 'text' in b && typeof b.text === 'string') {
      const t = b.text.trim()
      if (t) parts.push(t)
    }
  }
  return parts.join('\n')
}

function latestAssistantText(agent: Agent, turn: number): string {
  const events = agent.session.events
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i]
    if (ev.type === 'assistant/message' && ev.data.turn === turn) {
      return extractText(ev.data.message.content)
    }
  }
  return ''
}

function makeGateNotice(summary: string, body: string): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text: body }],
    source: {
      kind: 'plugin',
      plugin: name,
      form: 'notice',
      summary: boundContextSummary(summary),
    },
  })
}

/**
 * Restrict this agent preset to Formal Semantic Space tools and enforce
 * two-way FEL-only communication on both user input and assistant replies.
 * @param ctx - agent-scoped Cordis context
 * @param config - gate config
 */
export function apply(ctx: Context, config: Config) {
  const requested = config.allow.length > 0 ? config.allow : [...DEFAULT_ALLOW]
  let applied = false

  const attempt = (): boolean => {
    if (applied) return true
    const allow = requested.filter((toolName) => ctx.tools.get(toolName) !== undefined)
    if (allow.length === 0) return false
    try {
      ctx.tools.restrict({ allow })
    } catch (err) {
      ctx.logger.warn(
        `dms-fel gate: restrict deferred (${err instanceof Error ? err.message : String(err)})`,
      )
      return false
    }
    applied = true
    const missing = requested.filter((toolName) => !allow.includes(toolName))
    if (missing.length > 0) {
      ctx.logger.warn(`dms-fel gate: skipping unregistered tools: ${missing.join(', ')}`)
    }
    ctx.systemPrompt.section({
      name: 'dms:fel-enforced',
      order: 5,
      text: [
        '## FEL-enforced agent preset (strict two-way FEL)',
        '',
        'This session masks coding, planner, and Franklin MCP tools when those names are global.',
        'BOTH user input and assistant replies are mechanically gated to strictly valid FEL sentences (no prose).',
        'Non-FEL or ambiguous user messages are rejected at the gate with ambiguity diagnostics before reaching the model.',
        'Every assistant reply MUST consist solely of valid FEL sentences, one per line — non-FEL replies are intercepted and rejected.',
        'Durable meaning enters only via `fel_commit` or `feel_commit_to_fel`.',
        'For bash/fs/planner, switch to the `standard` preset on a **blank** new session.',
        `Allowlist active: ${allow.join(', ')}.`,
      ].join('\n'),
    })
    ctx.logger.info(`dms-fel gate: restricted to ${allow.length} tools`)
    return true
  }

  if (!attempt()) {
    ctx.logger.warn('dms-fel gate: FEL tools not visible yet; retrying without failing the mount')
    const timer = setInterval(() => {
      if (attempt()) clearInterval(timer)
    }, 200)
    ctx.effect(() => () => clearInterval(timer))
  }

  if (!config.enforceFelOnly) return

  const paths = resolveValidatorPaths(config)
  if (!paths.scriptPath || !paths.worldModelPath) {
    ctx.logger.warn(
      'dms-fel gate: two-way FEL validator inactive (set FEL_RESPONSE_PY and FEL_WM_PATH or place world-model beside this repo)',
    )
    return
  }

  const scriptPath = paths.scriptPath
  const worldModelPath = paths.worldModelPath
  const turnRetries = new Map<number, number>()

  // 1. User-side hard gate: block non-FEL / ambiguous user messages before the model runs.
  ctx.on('agent/pre-step', async ({ agent, messages, signal }, next): Promise<PreStepDecision> => {
    const userMessages = messages.filter((m) => m.source.kind === 'user')
    if (userMessages.length === 0) return await next()

    const combined = userMessages.map((m) => extractText(m.content)).filter(Boolean).join('\n')
    const res = await validateFelText({
      role: 'user',
      text: combined,
      scriptPath,
      worldModelPath,
      python: config.python,
      signal,
    })

    if (res.ok) return await next()

    const feedback = res.feedback || 'FEL GATE REJECTED: User input must be strictly valid FEL sentences.'
    try {
      agent.session.append(
        'user/message',
        makeGateNotice('User input rejected (not valid FEL)', feedback),
        { surfaceOp: 'append' },
      )
    } catch (err) {
      ctx.logger.warn(`dms-fel gate: failed to append rejection notice (${err instanceof Error ? err.message : String(err)})`)
    }
    return { kind: 'reject' }
  })

  // 2. Assistant-side hard gate: steer non-FEL replies back into strictly valid FEL.
  ctx.on('agent/turn-stopping', async ({ agent, turn, signal }) => {
    const text = latestAssistantText(agent, turn)
    if (!text) return

    const res = await validateFelText({
      role: 'assistant',
      text,
      scriptPath,
      worldModelPath,
      python: config.python,
      signal,
    })

    if (res.ok) {
      turnRetries.delete(turn)
      return
    }

    const retries = turnRetries.get(turn) ?? 0
    const feedback = res.feedback || 'FEL GATE REJECTED: Assistant reply must be strictly valid FEL sentences.'
    if (retries < config.maxAssistantRetries) {
      turnRetries.set(turn, retries + 1)
      agent.steer(makeGateNotice(
        `Assistant reply rejected (retry ${retries + 1}/${config.maxAssistantRetries})`,
        `${feedback}\n\nRewrite your entire reply as strictly valid FEL sentences only (one per line, no English prose).`,
      ))
      return
    }

    turnRetries.delete(turn)
    try {
      agent.session.append(
        'user/message',
        makeGateNotice('Assistant failed strict FEL validation', `${feedback}\n\n(Stopped after ${config.maxAssistantRetries} retries.)`),
        { surfaceOp: 'append' },
      )
    } catch (err) {
      ctx.logger.warn(`dms-fel gate: failed to log retry exhaustion (${err instanceof Error ? err.message : String(err)})`)
    }
  })

  ctx.logger.info(`dms-fel gate: strict two-way FEL enforcement active (wm=${worldModelPath})`)
}
