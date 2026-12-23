#!/bin/bash
set -euo pipefail
cd /opt/runner
start=$(date +%s%3N)
dockerd --iptables=false --ip6tables=false --bridge=none --ip-forward=false --ip-masq=false >/tmp/dockerd.log 2>&1 &
daemon=$!
cleanup() {
    kill "$daemon" 2>/dev/null || true
    wait "$daemon" 2>/dev/null || true
}
trap cleanup EXIT
for i in {1..150}; do
    if docker info >/dev/null 2>&1; then break; fi
    if ! kill -0 "$daemon" 2>/dev/null; then tail -n 12 /tmp/dockerd.log >&2; exit 1; fi
    sleep 0.1
done
docker info >/dev/null
echo "DOCKER_MS=$(($(date +%s%3N)-start))"
if [[ "$1" == build ]]; then
    DOCKER_BUILDKIT=0 docker build --network host -t go-sandbox-runner:v3 ./sandbox >/tmp/build.log 2>&1 || { tail -n 24 /tmp/build.log >&2; exit 1; }
    docker image inspect go-sandbox-runner:v3 --format '{{.Id}}'
else
    ./probe "$1"
fi
