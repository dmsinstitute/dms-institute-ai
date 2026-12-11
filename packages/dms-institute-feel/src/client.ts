/**
 * Spawn helper for Franklin FEEL/FEL Python bridges.
 *
 * @module @dms-institute/dsh-feel/client
 */
import { spawn } from 'node:child_process'
import { access, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type BridgeResult = Record<string, unknown> & { ok?: boolean }

/**
 * @param franklinRoot - Franklin checkout
 * @returns python executable path
 */
export async function resolveFranklinPython(franklinRoot: string): Promise<string> {
  for (const path of [
    `${franklinRoot}/.venv/bin/python`,
    `${franklinRoot}/.venv/bin/python3`,
  ]) {
    try {
      await access(path, fsConstants.X_OK)
      return path
    } catch {
      // continue
    }
  }
  return 'python3'
}

/**
 * Run a Franklin bridge CLI and parse JSON stdout.
 */
export async function runBridge(options: {
  python: string
  bridgePath: string
  franklinRoot: string
  args: string[]
  signal?: AbortSignal
}): Promise<BridgeResult> {
  const { python, bridgePath, franklinRoot, args, signal } = options
  const child = spawn(python, [bridgePath, ...args], {
    env: {
      ...process.env,
      FRANKLIN_ROOT: franklinRoot,
      PYTHONUNBUFFERED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    signal,
  })

  let stdout = ''
  let stderr = ''
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk
  })
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk
  })

  const code: number = await new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (exitCode) => resolve(exitCode ?? 1))
  })

  const text = stdout.trim()
  if (!text) {
    throw new Error(
      `bridge produced no JSON (exit ${code}): ${stderr.slice(0, 800) || 'no stderr'}`,
    )
  }
  let parsed: BridgeResult
  try {
    parsed = JSON.parse(text) as BridgeResult
  } catch {
    throw new Error(`bridge returned non-JSON (exit ${code}): ${text.slice(0, 400)}`)
  }
  if (code !== 0 && parsed.ok !== false) {
    parsed = { ...parsed, ok: false, exitCode: code }
  }
  if (stderr.trim() && parsed.ok === false) {
    parsed = { ...parsed, bridgeStderr: stderr.slice(0, 500) }
  }
  return parsed
}

/**
 * Write a JSON state object to a temp file for --state-file.
 * @param state - PhysicalState-like object
 * @returns absolute path (caller should delete)
 */
export async function writeStateFile(state: unknown): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-feel-'))
  const path = join(dir, 'state.json')
  await writeFile(path, JSON.stringify(state ?? {}), 'utf8')
  return path
}

/**
 * Remove temp state file and its directory.
 * @param statePath - path from writeStateFile
 */
export async function cleanupStateFile(statePath: string): Promise<void> {
  const dir = join(statePath, '..')
  await rm(dir, { recursive: true, force: true })
}
