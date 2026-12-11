/**
 * Franklin FEL bridge client (Python CLI with harness acknowledgement).
 *
 * @module @dms-institute/dsh-fel/client
 */
import { spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'

export type FelBridgeResult = Record<string, unknown> & { ok?: boolean }

/**
 * Resolve a usable Python interpreter under FRANKLIN_ROOT.
 * @param franklinRoot - Franklin checkout
 * @returns absolute python path
 */
export async function resolveFranklinPython(franklinRoot: string): Promise<string> {
  const candidates = [
    `${franklinRoot}/.venv/bin/python`,
    `${franklinRoot}/.venv/bin/python3`,
  ]
  for (const path of candidates) {
    try {
      await access(path, fsConstants.X_OK)
      return path
    } catch {
      // try next
    }
  }
  return 'python3'
}

/**
 * Run one fel-bridge.py command and parse JSON stdout.
 * @param options - paths and argv
 * @returns parsed JSON object
 */
export async function runFelBridge(options: {
  python: string
  bridgePath: string
  franklinRoot: string
  args: string[]
  signal?: AbortSignal
}): Promise<FelBridgeResult> {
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
      `fel-bridge produced no JSON (exit ${code}): ${stderr.slice(0, 800) || 'no stderr'}`,
    )
  }
  let parsed: FelBridgeResult
  try {
    parsed = JSON.parse(text) as FelBridgeResult
  } catch {
    throw new Error(
      `fel-bridge returned non-JSON (exit ${code}): ${text.slice(0, 400)}`,
    )
  }
  if (code !== 0 && parsed.ok !== false) {
    parsed = { ...parsed, ok: false, exitCode: code }
  }
  if (stderr.trim() && parsed.ok === false) {
    parsed = { ...parsed, bridgeStderr: stderr.slice(0, 500) }
  }
  return parsed
}
