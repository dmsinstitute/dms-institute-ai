/**
 * FEEL (physical language) subset plugin — projects into FEL Formal Semantic Space.
 *
 * @module @dms-institute/dsh-feel
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { type JsonSchemaNode } from '@deepseek-ai/dsh-tools'
import {
  cleanupStateFile,
  resolveFranklinPython,
  runBridge,
  writeStateFile,
} from './client.ts'

export const name = 'dms-institute-feel'
export const inject = ['systemPrompt', 'tools']

/** Plugin configuration. */
export const Config = z.object({
  franklinRoot: z.string().default('../franklin'),
  bridgePath: z.string().default(''),
  toolPrefix: z.string().default('feel_'),
  /** On successful feel_commit_to_fel, conclude the agent turn. */
  concludeOnCommit: z.boolean().default(true),
  failOnStartupError: z.boolean().default(false),
})
export type Config = z.infer<typeof Config>

const PACKAGE_ROOT = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(PACKAGE_ROOT, '../../..')
const openObject: JsonSchemaNode = { type: 'object', additionalProperties: true }

const stateParam: JsonSchemaNode = {
  type: 'object',
  properties: {
    state: {
      type: 'object',
      additionalProperties: true,
      description:
        'FEEL PhysicalState JSON (schema_id franklin.physical_language.v1, state_id, entities, …)',
    },
  },
  required: ['state'],
  additionalProperties: false,
}

function loadPrompt(): string {
  return readFileSync(join(REPO_ROOT, 'prompts', 'feel.md'), 'utf8').trim()
}

function asObject(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return { result: value }
}

function renderJson(_args: unknown, value: unknown) {
  return [{
    type: 'text' as const,
    text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  }]
}

/**
 * Register FEEL prompt + tools that feed into FEL.
 */
export async function apply(ctx: Context, config: Config) {
  const prefix = config.toolPrefix
  const franklinRoot = config.franklinRoot
  const bridgePath = config.bridgePath || join(REPO_ROOT, 'scripts', 'feel-bridge.py')
  const python = await resolveFranklinPython(franklinRoot)

  const runWithState = async (
    command: string,
    state: unknown,
    extraArgs: string[] = [],
    signal?: AbortSignal,
  ) => {
    const statePath = await writeStateFile(state)
    try {
      return await runBridge({
        python,
        bridgePath,
        franklinRoot,
        args: [command, '--state-file', statePath, ...extraArgs],
        signal,
      })
    } finally {
      await cleanupStateFile(statePath)
    }
  }

  ctx.systemPrompt.section({
    name: 'dms:feel',
    order: 25,
    text: loadPrompt(),
  })

  const disposers: Array<() => void> = []
  ctx.effect(() => () => {
    for (const dispose of disposers.splice(0)) dispose()
  })

  disposers.push(ctx.tools.register({
    name: `${prefix}status`,
    description: 'Check FEEL bridge health (physical-language subset → FEL).',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: openObject, render: renderJson },
    async execute(_args, exec) {
      try {
        const schema = await runBridge({
          python,
          bridgePath,
          franklinRoot,
          args: ['schema'],
          signal: exec.signal,
        })
        return asObject({
          ok: schema.ok !== false,
          franklinRoot,
          bridgePath,
          concludeOnCommit: config.concludeOnCommit,
          subsetOf: 'FEL',
        })
      } catch (err) {
        return {
          ok: false,
          detail: err instanceof Error ? err.message : String(err),
        }
      }
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}schema`,
    description:
      'FEEL (Franklin physical language) schema and closed vocabulary. '
      + 'FEEL is a subset of FEL: physical operators/arguments in Formal Semantic Space.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: openObject, render: renderJson },
    async execute(_args, exec) {
      return asObject(await runBridge({
        python,
        bridgePath,
        franklinRoot,
        args: ['schema'],
        signal: exec.signal,
      }))
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}check`,
    description:
      'Validate a FEEL PhysicalState (closed vocabulary + refs). Does not touch FEL. '
      + 'Required before feel_to_fel or feel_commit_to_fel.',
    parameters: stateParam,
    output: { schema: openObject, render: renderJson },
    async execute(args, exec) {
      const state = (args as { state: unknown }).state
      const result = await runWithState('check', state, [], exec.signal)
      if (result.ok === false) {
        throw new Error(`FEEL check refused: ${JSON.stringify(result.report ?? result.error ?? result)}`)
      }
      return asObject(result)
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}compile`,
    description:
      'Compile FEEL state into a Franklin WorldModel projection (not Institute FEL adopt). '
      + 'physical_validation stays false.',
    parameters: stateParam,
    output: { schema: openObject, render: renderJson },
    async execute(args, exec) {
      const state = (args as { state: unknown }).state
      const result = await runWithState('compile', state, [], exec.signal)
      if (result.ok === false) {
        throw new Error(`FEEL compile refused: ${JSON.stringify(result.error ?? result)}`)
      }
      return asObject(result)
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}to_fel`,
    description:
      'Project a valid FEEL state into Institute FEL source (typed concepts/relations). '
      + 'Does not adopt — pass the fel_source to fel_check/fel_commit, or use feel_commit_to_fel.',
    parameters: stateParam,
    output: { schema: openObject, render: renderJson },
    async execute(args, exec) {
      const state = (args as { state: unknown }).state
      const result = await runWithState('to-fel', state, [], exec.signal)
      if (result.ok === false) {
        throw new Error(`FEEL→FEL projection refused: ${JSON.stringify(result.error ?? result)}`)
      }
      return asObject(result)
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}commit_to_fel`,
    description:
      'STRICT: check FEEL, project to FEL source, FEL-compile, and ADOPT into the live FEL world only if both checkers accept. '
      + 'This is how physical-language structure is added to Formal Semantic Space. Concludes the turn on success.',
    parameters: stateParam,
    output: { schema: openObject, render: renderJson },
    async execute(args, exec) {
      const state = (args as { state: unknown }).state
      const result = await runWithState(
        'commit-to-fel',
        state,
        ['--adopt'],
        exec.signal,
      )
      if (result.ok === false || result.adopted !== true) {
        throw new Error(
          `FEEL→FEL commit refused: ${JSON.stringify(result.diagnostics ?? result.error ?? result)}`,
        )
      }
      if (config.concludeOnCommit) {
        exec.concludeTurn()
      }
      return asObject({
        ...result,
        note: 'Adopted as FEL theory structure from FEEL subset; physical_validation remains false.',
      })
    },
  }))

  disposers.push(ctx.tools.register({
    name: `${prefix}predict`,
    description:
      'Symbolically predict next FEEL state from state + action (no FEL adopt).',
    parameters: {
      type: 'object',
      properties: {
        state: { type: 'object', additionalProperties: true },
        action: { type: 'object', additionalProperties: true },
      },
      required: ['state', 'action'],
      additionalProperties: false,
    },
    output: { schema: openObject, render: renderJson },
    async execute(args, exec) {
      const a = args as { state: unknown; action: unknown }
      const statePath = await writeStateFile(a.state)
      const actionPath = await writeStateFile(a.action)
      try {
        return asObject(await runBridge({
          python,
          bridgePath,
          franklinRoot,
          args: [
            'predict',
            '--state-file',
            statePath,
            '--action-file',
            actionPath,
          ],
          signal: exec.signal,
        }))
      } finally {
        await cleanupStateFile(statePath)
        await cleanupStateFile(actionPath)
      }
    },
  }))

  ctx.logger.info(
    `dms-institute-feel: FEEL⊂FEL tools registered (prefix=${prefix})`,
  )

  void runBridge({
    python,
    bridgePath,
    franklinRoot,
    args: ['schema'],
    signal: AbortSignal.timeout(25000),
  }).then((probe) => {
    if (probe.ok === false) {
      ctx.logger.warn(`dms-institute-feel: probe failed: ${String(probe.error)}`)
    }
  }).catch((err: unknown) => {
    ctx.logger.warn(
      `dms-institute-feel: bridge unavailable at boot (${err instanceof Error ? err.message : String(err)})`,
    )
  })
}
