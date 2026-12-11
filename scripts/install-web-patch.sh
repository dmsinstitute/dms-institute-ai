#!/usr/bin/env bash
# Install (or refresh) the DMS Institute patch into the local web profile.
# Renders __DMS_INSTITUTE_AI__ to this clone's path. Backs up a differing dest first.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DSH_HOME="${DSH_HOME:-${HOME}/.dsh}"
DEST_DIR="${DSH_HOME}/profiles/web"
DEST="${DEST_DIR}/cordis.patch.yml"

mkdir -p "${DEST_DIR}"
RENDERED="$(mktemp)"
trap 'rm -f "${RENDERED}"' EXIT
"${ROOT}/scripts/render-patch.sh" "${RENDERED}"

if [[ -f "${DEST}" ]] && cmp -s "${RENDERED}" "${DEST}"; then
  echo "already installed: ${DEST}"
else
  dest_body=""
  if [[ -f "${DEST}" ]]; then
    dest_body="$(grep -v '^[[:space:]]*#' "${DEST}" | tr -d '[:space:]')"
  fi
  if [[ -f "${DEST}" && -n "${dest_body}" && "${dest_body}" != "[]" ]]; then
    backup="${DEST}.bak.$(date +%Y%m%d%H%M%S)"
    cp "${DEST}" "${backup}"
    echo "backed up previous patch to ${backup}"
  fi
  cp "${RENDERED}" "${DEST}"
  echo "installed: ${DEST}"
fi

"${ROOT}/scripts/install-fel-preset.sh"

echo "launch with: dsh web   (or ${ROOT}/scripts/run-web.sh)"
echo "default agent preset: dms-fel (standard = coding tools, dms-fel = theory-only)"
echo "fully quit any running dsh web before a new session will pick this up"
