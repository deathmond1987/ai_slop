#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

IMAGE="${IMAGE:-steam-calendar-windows-build:latest}"
BASE_IMAGE="${BASE_IMAGE:-steam-calendar-desktop-base:latest}"
DOCKERFILE="${DOCKERFILE:-desktop/Dockerfile.windows}"

node scripts/release/version.mjs sync

if ! docker image inspect "$BASE_IMAGE" >/dev/null 2>&1; then
  IMAGE="$BASE_IMAGE" bash desktop/scripts/build-base.sh
fi

cache_args=()
if [ -n "${CACHE_FROM:-}" ]; then
  cache_args+=(--cache-from "$CACHE_FROM")
fi
if [ -n "${CACHE_TO:-}" ]; then
  cache_args+=(--cache-to "$CACHE_TO" --load)
fi

if [ "${#cache_args[@]}" -gt 0 ]; then
  docker buildx build \
    "${cache_args[@]}" \
    -f "$DOCKERFILE" \
    --build-arg "BASE_IMAGE=$BASE_IMAGE" \
    -t "$IMAGE" \
    .
else
  docker build \
    -f "$DOCKERFILE" \
    --build-arg "BASE_IMAGE=$BASE_IMAGE" \
    -t "$IMAGE" \
    .
fi
