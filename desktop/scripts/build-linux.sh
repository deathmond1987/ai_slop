#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

IMAGE="${IMAGE:-steam-calendar-linux-build:latest}"
DOCKERFILE="${DOCKERFILE:-desktop/Dockerfile.linux}"

node scripts/release/version.mjs sync

# Base image tagged by build-context content hash: reused only when the
# content is byte-identical. Fixes the stale-base bug where a release reused a
# base baked from an older tag's sources (v1.2.26 shipped v1.2.25's web build).
base_hash="$(node desktop/scripts/content-hash.mjs base)"
BASE_IMAGE="${BASE_IMAGE:-steam-calendar-desktop-base:src-${base_hash}}"

# Prebaked rust deps (Dockerfile.deps.linux). CI passes the registry image via
# RUST_DEPS_IMAGE_LINUX (the desktop-deps job guarantees it exists); locally
# the hash-tagged image is built on demand. GitHub-mirror runs have neither,
# so they fall back to the local build as well.
RUST_DEPS_IMAGE="${RUST_DEPS_IMAGE_LINUX:-}"
if [ -z "$RUST_DEPS_IMAGE" ]; then
  deps_hash="$(node desktop/scripts/content-hash.mjs rust linux)"
  RUST_DEPS_IMAGE="steam-calendar-desktop-deps:deps-linux-${deps_hash}"
  if ! docker image inspect "$RUST_DEPS_IMAGE" >/dev/null 2>&1; then
    IMAGE="$RUST_DEPS_IMAGE" bash desktop/scripts/build-rust-deps.sh linux
  fi
fi

if ! docker image inspect "$BASE_IMAGE" >/dev/null 2>&1; then
  IMAGE="$BASE_IMAGE" bash desktop/scripts/build-base.sh
fi

export DOCKER_BUILDKIT=1
docker build \
  -f "$DOCKERFILE" \
  --build-arg "BASE_IMAGE=$BASE_IMAGE" \
  --build-arg "RUST_DEPS_IMAGE=$RUST_DEPS_IMAGE" \
  -t "$IMAGE" \
  .
