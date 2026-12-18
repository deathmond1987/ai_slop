#!/usr/bin/env bash
set -euo pipefail

# Builds the prebaked rust dependency image (Dockerfile.deps.<platform>):
# toolchain + compiled dependency tree, tagged deps-<platform>-<hash> where
# the hash covers Cargo.lock, the version-normalized app Cargo.toml, the stub
# generator and the deps Dockerfile. CI (the desktop-deps job) passes the
# registry image via IMAGE=...; local runs use the hash-tagged name and reuse
# it when present.

platform="${1:-}"
case "$platform" in
  linux|windows) ;;
  *)
    echo "Usage: bash desktop/scripts/build-rust-deps.sh <linux|windows>" >&2
    exit 1
    ;;
esac

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

node desktop/scripts/make-deps-stub.mjs

DOCKERFILE="${DOCKERFILE:-desktop/Dockerfile.deps.$platform}"

if [ -z "${IMAGE:-}" ]; then
  deps_hash="$(node desktop/scripts/content-hash.mjs rust "$platform")"
  IMAGE="steam-calendar-desktop-deps:deps-$platform-$deps_hash"
fi

export DOCKER_BUILDKIT=1
docker build -f "$DOCKERFILE" -t "$IMAGE" .

printf 'Rust deps image: %s\n' "$IMAGE"
