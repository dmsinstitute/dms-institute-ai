#!/usr/bin/env bash
# Replace __DMS_INSTITUTE_AI__ in the patch with this clone's absolute path.
# Usage: render-patch.sh [dest]
#   dest omitted → stdout
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="${ROOT}/patches/cordis.patch.yml"
DEST="${1:-}"

if [[ ! -f "${SRC}" ]]; then
  echo "missing ${SRC}" >&2
  exit 1
fi

rendered="$(sed "s|__DMS_INSTITUTE_AI__|${ROOT}|g" "${SRC}")"
if [[ -n "${DEST}" ]]; then
  mkdir -p "$(dirname "${DEST}")"
  printf '%s\n' "${rendered}" > "${DEST}"
else
  printf '%s\n' "${rendered}"
fi
