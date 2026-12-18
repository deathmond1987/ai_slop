#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

DOCKERFILE="${DOCKERFILE:-desktop/Dockerfile.base}"

node scripts/release/version.mjs sync

# The default tag encodes the build-context content hash, so the image is
# reused only when its inputs are byte-identical (no more stale bases from an
# older tag). Callers (build-linux.sh / build-windows.sh) compute the same
# hash, check for the image and pass IMAGE=<base>:src-<hash> explicitly.
if [ -z "${IMAGE:-}" ]; then
  base_hash="$(node desktop/scripts/content-hash.mjs base)"
  IMAGE="steam-calendar-desktop-base:src-${base_hash}"
fi

docker build -f "$DOCKERFILE" -t "$IMAGE" .
