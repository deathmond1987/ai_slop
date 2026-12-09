#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

IMAGE="${IMAGE:-steam-calendar-desktop-base:latest}"
DOCKERFILE="${DOCKERFILE:-desktop/Dockerfile.base}"

node scripts/release/version.mjs sync

cache_args=()
if [ -n "${CACHE_FROM:-}" ]; then
  cache_args+=(--cache-from "$CACHE_FROM")
fi
if [ -n "${CACHE_TO:-}" ]; then
  cache_args+=(--cache-to "$CACHE_TO" --load)
fi

if [ "${#cache_args[@]}" -gt 0 ]; then
  docker buildx build "${cache_args[@]}" -f "$DOCKERFILE" -t "$IMAGE" .
else
  docker build -f "$DOCKERFILE" -t "$IMAGE" .
fi
