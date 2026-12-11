/**
 * Strict FEL / Formal Semantic Space plugin for DeepSeek Harness.
 *
 * Words are typed functions/relations. Durable meaning enters the world only
 * when Franklin's FEL compiler accepts it (`fel_commit` / `fel_check`).
 *
 * @module @dms-institute/dsh-fel
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { type JsonSchemaNode } from '@deepseek-ai/dsh-tools'
import { resolveFranklinPython, runFelBridge } from './client.ts'

export const name = 'dms-institute-fel'
export const inject = ['systemPrompt', 'tools']

/** Plugin configuration. */
export const Config = z.object({
  /** Franklin checkout containing `src/` and preferably `.venv`. */
  franklinRoot: z.string().default('../franklin'),
  /** Absolute path to fel-bridge.py (optional; defaults beside this repo). */
  bridgePath: z.string().default(''),
  /** Model-facing tool prefix. */
  toolPrefix: z.string().default('fel_'),
  /** On successful fel_commit, mark the agent turn terminal. */
  concludeOnCommit: z.boolean().default(true),
  /** Reject plugin activation if the bridge cannot run schema. */
  failOnStartupError: z.boolean().default(false),
})
export type Config = z.infer<typeof Config>

const PACKAGE_ROOT = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(PACKAGE_ROOT, '../../..')

const openObject: JsonSchemaNode = { type: 'object', additionalProperties: true }

/**
 * @returns FEL strict-mode system prompt
 */
function loadPrompt(): string {
  return readFileSync(join(REPO_ROOT, 'prompts', 'fel-world.md'), 'utf8').trim()
}

/**
 * @param value - bridge payload
 * @returns object for tool output schema
 */
function asObject(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return { result: value }
}

/**
 * @param _args - unused
 * @param value - canonical value
 */
function renderJson(_args: unknown, value: unknown) {
  return [{
    type: 'text' as const,
    text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  }]
}

/**
 * Register FEL prompt + strict compile-gated tools.
 * @param ctx - Cordis context
 * @param config - plugin config
 */
export async function apply(ctx: Context, config: Config) {
  const prefix = config.toolPrefix
  const franklinRoot = config.franklinRoot
  const bridgePath = config.bridgePath
    || join(REPO_ROOT, 'scripts', 'fel-bridge.py')
  const python = await resolveFranklinPython(franklinRoot)

  const run = (args: string[], signal?: AbortSignal) => runFelBridge({
    python,
    bridgePath,
    franklinRoot,
    args,
    signal,
  })

  ctx.systemPrompt.section({
    name: 'dms:fel-world',
    order: 20,
    text: loadPrompt(),
  })

  const disposers: Array<() => void> = []
  ctx.effect(() => () => {
    for (const dispose of disposers.splice(0)) dispose()
  })

  // Register before any Franklin probe. Awaiting the probe used to delay tools
  // until after session create, which made the dms-fel gate throw and the UI
  // fall back to `standard`.

  disposers.push(ctx.tools.register({
    name: `${prefix}status`,
    description: 'Check FEL bridge / Franklin checkout health for strict world-model tools.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: openObject, render: renderJson },
    async execute(_args, exec) {
      try {
        const schema = await run(['schema'], exec.signal)
        return asObject({
          ok: schema.ok !== false,
          franklinRoot,
          bridgePath,
          python,
          concludeOnCommit: config.concludeOnCommit,
          schemaProbe: schema.ok !== false ? 'ok' : schema,
        })
      } catch (err) {
        return {
          ok: false,
          franklinRoot,
          bridgePath,
          detail: err instanceof Error ? err.message : String(err),
        }
      }
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}schema`,
    description:
      'Return the FEL Formal Semantic Space schema (kinds, pipeline, honesty). '
      + 'Words are typed functions/relations; read this before composing FEL source.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: openObject, render: renderJson },
    async execute(_args, exec) {
      return asObject(await run(['schema'], exec.signal))
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}snapshot`,
    description: 'Compiled FEL world DAG snapshot (Poincaré layout + diagnostics). Theory structure only — not physical_validation.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: openObject, render: renderJson },
    async execute(_args, exec) {
      return asObject(await run(['snapshot'], exec.signal))
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}concept`,
    description: 'Fetch one FEL concept by id: definition, dependencies, dependents.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Concept id' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: { schema: openObject, render: renderJson },
    async execute(args, exec) {
      const id = String((args as { id: string }).id)
      return asObject(await run(['concept', '--id', id], exec.signal))
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}check`,
    description:
      'Compile FEL source WITHOUT adopting it into the live world. '
      + 'Use to verify typed function/relation structure before commit. '
      + 'Rejects are typed diagnostics — fix source and retry. Does not conclude the turn.',
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'FEL source text' },
      },
      required: ['source'],
      additionalProperties: false,
    },
    output: { schema: openObject, render: renderJson },
    async execute(args, exec) {
      const source = String((args as { source: string }).source)
      const result = await run(['check', '--source', source, '--no-adopt'], exec.signal)
      if (result.ok === false) {
        throw new Error(
          `FEL check refused: ${JSON.stringify(result.diagnostics ?? result.error ?? result)}`,
        )
      }
      return asObject(result)
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}commit`,
    description:
      'STRICT WORLD UPDATE: compile FEL source and ADOPT it into the live world only if the compiler accepts. '
      + 'Only call after checking fel_snapshot and resolving any ambiguity or underspecification in what the user asked for. '
      + 'This is the only harness channel that may add durable concepts/relations. '
      + 'On success, concludes the agent turn. On failure, returns diagnostics — do not narrate acceptance in prose.',
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'FEL source text to compile and adopt' },
      },
      required: ['source'],
      additionalProperties: false,
    },
    output: { schema: openObject, render: renderJson },
    async execute(args, exec) {
      const source = String((args as { source: string }).source)
      const result = await run(['commit', '--source', source, '--adopt'], exec.signal)
      if (result.ok === false || result.adopted !== true) {
        throw new Error(
          `FEL commit refused (not adopted): ${JSON.stringify(result.diagnostics ?? result.error ?? result)}`,
        )
      }
      if (config.concludeOnCommit) {
        exec.concludeTurn()
      }
      return asObject({
        ...result,
        enforced: 'fel_compile',
        note: 'Adopted theory structure only; physical_validation remains false.',
      })
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}propose`,
    description:
      'Ask Franklin to draft FEL from a natural-language request, then compile. '
      + 'Default does NOT adopt. Prefer writing FEL yourself and fel_check/fel_commit when possible. '
      + 'Unconfigured LLM stays not_configured — never invent FEL in chat as if adopted.',
    parameters: {
      type: 'object',
      properties: {
        request: { type: 'string', description: 'What to express in FEL' },
        adopt: {
          type: 'boolean',
          description: 'Adopt only if compile succeeds (default false)',
        },
      },
      required: ['request'],
      additionalProperties: false,
    },
    output: { schema: openObject, render: renderJson },
    async execute(args, exec) {
      const a = args as { request: string; adopt?: boolean }
      const argv = ['propose', '--request', a.request]
      argv.push(a.adopt ? '--adopt' : '--no-adopt')
      return asObject(await run(argv, exec.signal))
    },
  }))

  ctx.logger.info(
    `dms-institute-fel: strict FEL tools registered (prefix=${prefix}, concludeOnCommit=${config.concludeOnCommit})`,
  )

  void run(['schema'], AbortSignal.timeout(20000)).then((probe) => {
    if (probe.ok === false) {
      if (config.failOnStartupError) {
        ctx.logger.error(`dms-institute-fel: ${String(probe.error ?? 'schema probe failed')}`)
      } else {
        ctx.logger.warn(`dms-institute-fel: bridge probe failed: ${String(probe.error)}`)
      }
    }
  }).catch((err: unknown) => {
    ctx.logger.warn(
      `dms-institute-fel: bridge unavailable at boot (${err instanceof Error ? err.message : String(err)}); tools will retry`,
    )
  })
}
