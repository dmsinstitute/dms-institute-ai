#!/usr/bin/env bash
# Symlink DeepSeek Harness peer packages so absolute-path Cordis plugins can import them.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DSH_HOME="${DSH_HOME:-${HOME}/.dsh}"
PROF="${DSH_HOME}/profiles/node_modules/@deepseek-ai"

if [[ ! -d "${PROF}" ]]; then
  echo "missing ${PROF}; boot dsh web once to populate the profile node_modules" >&2
  exit 1
fi

PEERS=(cordis dsh-tools dsh-system-prompt schemastery dsh-llm dsh-session dsh-scope dsh-agent dsh-invariants)

link_into() {
  local dest="$1"
  mkdir -p "${dest}/@deepseek-ai"
  for pkg in "${PEERS[@]}"; do
    if [[ -e "${PROF}/${pkg}" ]]; then
      ln -sfn "${PROF}/${pkg}" "${dest}/@deepseek-ai/${pkg}"
    fi
  done
}

link_into "${ROOT}/node_modules"
link_into "${ROOT}/packages/dms-institute-instructions/node_modules"
link_into "${ROOT}/packages/dms-institute-planner/node_modules"
link_into "${ROOT}/packages/dms-institute-fel/node_modules"
link_into "${ROOT}/packages/dms-institute-feel/node_modules"
echo "linked DSH peers from ${PROF}"
