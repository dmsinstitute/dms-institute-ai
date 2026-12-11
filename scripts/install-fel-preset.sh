#!/usr/bin/env bash
# Install (or refresh) agent presets into $DSH_HOME/.agent-presets.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC_ROOT="${ROOT}/agent-presets"
DSH_HOME="${DSH_HOME:-${HOME}/.dsh}"
DEST_ROOT="${DSH_HOME}/.agent-presets"

if [[ ! -d "${SRC_ROOT}" ]]; then
  echo "missing ${SRC_ROOT}" >&2
  exit 1
fi

mkdir -p "${DEST_ROOT}"
PEERS="${DSH_HOME}/profiles/node_modules/@deepseek-ai"
for src in "${SRC_ROOT}"/*; do
  [[ -d "${src}" ]] || continue
  [[ -f "${src}/agent.cordis.yml" ]] || continue
  id="$(basename "${src}")"
  dest="${DEST_ROOT}/${id}"
  rm -rf "${dest}"
  mkdir -p "${dest}"
  cp -a "${src}/." "${dest}/"
  # gate.ts imports @deepseek-ai/*; home presets are outside the repo node_modules walk.
  if [[ -d "${PEERS}" ]]; then
    mkdir -p "${dest}/node_modules"
    ln -sfn "${PEERS}" "${dest}/node_modules/@deepseek-ai"
  fi
  echo "installed agent preset: ${dest}"
done
