#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

npm test
npm run test:bridge
npm run typegen
npm run lint
npx tsc --noEmit
npm run build
npm run test:auth:render
npm run test:smoke
