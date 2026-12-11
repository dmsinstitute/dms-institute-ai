#!/usr/bin/env bash
# Launch DeepSeek Harness Web UI with the DMS Institute overlay.
# Renders the patch for this clone and installs it into the web profile when
# it differs (so taskbar `dsh web` matches). Never pass --patch on top of an
# already-installed copy — duplicate entry ids would fail boot.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DSH_ROOT="${DSH_ROOT:-${HOME}/.local/opt/dsh}"
DSH_HOME="${DSH_HOME:-${HOME}/.dsh}"
NODE_BIN="${DSH_ROOT}/node/bin/node"
DSH_BIN="${DSH_ROOT}/app/node_modules/@deepseek-ai/dsh/lib/bin.js"
PROFILE_PATCH="${DSH_HOME}/profiles/web/cordis.patch.yml"
PATCH_ARGS=()

if [[ ! -x "${NODE_BIN}" ]]; then
  echo "dsh node not found at ${NODE_BIN}; set DSH_ROOT (default: ~/.local/opt/dsh)" >&2
  exit 1
fi
if [[ ! -f "${DSH_BIN}" ]]; then
  echo "dsh bin not found at ${DSH_BIN}; set DSH_ROOT" >&2
  exit 1
fi

RENDERED="$(mktemp)"
trap 'rm -f "${RENDERED}"' EXIT
"${ROOT}/scripts/render-patch.sh" "${RENDERED}"

if [[ ! -e "${ROOT}/packages/dms-institute-planner/node_modules/@deepseek-ai/dsh-tools" \
   || ! -e "${ROOT}/packages/dms-institute-fel/node_modules/@deepseek-ai/dsh-tools" \
   || ! -e "${ROOT}/packages/dms-institute-feel/node_modules/@deepseek-ai/dsh-tools" ]]; then
  "${ROOT}/scripts/link-dsh-peers.sh"
fi

if [[ ! -f "${DSH_HOME}/.agent-presets/dms-fel/agent.cordis.yml" ]] \
   || ! cmp -s "${ROOT}/agent-presets/dms-fel/agent.cordis.yml" \
               "${DSH_HOME}/.agent-presets/dms-fel/agent.cordis.yml" 2>/dev/null \
   || ! cmp -s "${ROOT}/agent-presets/dms-fel/gate.ts" \
               "${DSH_HOME}/.agent-presets/dms-fel/gate.ts" 2>/dev/null; then
  "${ROOT}/scripts/install-fel-preset.sh"
fi

export DMS_INSTITUTE_AI="${ROOT}"
export DMS_API_URL="${DMS_API_URL:-http://127.0.0.1:8787}"
export DMS_USER_ID="${DMS_USER_ID:-user_dev_local}"
export PATH="${DSH_ROOT}/node/bin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"

# Do not export empty FRANKLIN_ROOT — that would override the patch YAML fallback.
if [[ -n "${FRANKLIN_ROOT:-}" ]]; then
  export FRANKLIN_ROOT
  export FRANKLIN_MCP="${FRANKLIN_MCP:-${FRANKLIN_ROOT}/scripts/franklin-mcp}"
fi

if [[ -f "${PROFILE_PATCH}" ]] && cmp -s "${RENDERED}" "${PROFILE_PATCH}"; then
  PATCH_ARGS=()
else
  # Keep the web profile in sync so taskbar `dsh web` uses this clone too.
  "${ROOT}/scripts/install-web-patch.sh"
  PATCH_ARGS=()
fi

if [[ "${1:-}" == "--dump-config" ]]; then
  shift
  exec "${NODE_BIN}" "${DSH_BIN}" --profile web "${PATCH_ARGS[@]}" --dump-config "$@"
fi

exec "${NODE_BIN}" "${DSH_BIN}" web "${PATCH_ARGS[@]}" "$@"
