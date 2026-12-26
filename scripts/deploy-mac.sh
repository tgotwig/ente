#!/usr/bin/env bash
# Builds the Mac app (M chips only) and puts it into /Applications, in the place of the stock app.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
COMMIT=$(git describe --always --dirty --exclude '*')
APP=/Applications/ente.app

rm -rf desktop/out desktop/dist
docker build --target mac --output desktop/out -f scripts/web.Dockerfile .

cd desktop
[[ node_modules/.package-lock.json -nt package-lock.json ]] || npm ci
node scripts/postinstall.mjs --if-needed
npm run codegen:napi
npx tsc

# This replaces the hook of the stock build, which also compiles everything for Intel.
node scripts/napi.js build
rm -rf build/napi build/onnxruntime
mkdir build/napi build/onnxruntime
cp rust-bindings/index.darwin-arm64.node build/napi
cp -R node_modules/.cache/ente-onnxruntime/arm64 build/onnxruntime
npx electron-builder --dir --arm64 -c.npmRebuild=false -c.mac.timestamp=none -c.buildVersion="$COMMIT"

RUNNING="^$APP/Contents/MacOS/ente"
if pkill -INT -f "$RUNNING"; then
    echo "Closing Ente ..."
    for _ in $(seq 30); do pgrep -fq "$RUNNING" || break; sleep 1; done
fi
if pgrep -fq "$RUNNING"; then
    echo "❌ Ente is still open, maybe it uploads something. Quit it and try again." >&2
    exit 1
fi
# The old app is deleted last, so a failed step never leaves half of it.
[[ ! -d $APP ]] || mv "$APP" dist
mv dist/mac-arm64/ente.app "$APP"
rm -rf dist/ente.app

# Like a click in the Dock: without the variables of this shell.
env -i open "$APP"
echo "✅ ente.app is built from commit $COMMIT"
