/**
 * DMS Institute instructions: Franklin operating rules.
 * FEL FSS is owned by `@dms-institute/dsh-fel`; Planner by `@dms-institute/dsh-planner`.
 *
 * @module @dms-institute/dsh-instructions
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'

export const name = 'dms-institute-instructions'
export const inject = ['systemPrompt']

/** Repo root: packages/dms-institute-instructions/src → ../../.. */
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..')

/**
 * Load a prompt markdown file from the repo `prompts/` directory.
 * @param file - basename under `prompts/`
 * @returns trimmed file contents
 */
function loadPrompt(file: string): string {
  return readFileSync(join(REPO_ROOT, 'prompts', file), 'utf8').trim()
}

/**
 * Register Franklin operating sections on the global system prompt.
 * @param ctx - Cordis context with `systemPrompt` injected
 */
export function apply(ctx: Context) {
  ctx.systemPrompt.section({
    name: 'dms:franklin',
    order: 10,
    text: loadPrompt('franklin.md'),
  })
}
