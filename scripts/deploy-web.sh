#!/usr/bin/env bash
# Builds the photos page and puts it on the home server: build, copy, restart.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
SERVER=${SERVER:-pi}
STACK=${STACK:-docker/end-user/ente}

task build
docker save ente-web:local | ssh "$SERVER" docker load
ssh "$SERVER" "cd $STACK && task up"

echo "Waiting for the new page ..."
ssh "$SERVER" bash -s <<'REMOTE'
for _ in $(seq 60); do
    read -r health commit < <(docker inspect ente-web --format '{{.State.Health.Status}} {{index .Config.Labels "ente-fork"}}')
    if [[ "$health" == healthy ]]; then
        echo "✅ ente-web runs commit $commit"
        # Remove the versions from before.
        docker image prune --force --filter label=ente-fork >/dev/null
        exit
    fi
    sleep 1
done
echo "❌ ente-web is $health, see: docker logs ente-web" >&2
exit 1
REMOTE
