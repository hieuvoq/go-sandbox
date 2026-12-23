#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ${CODESPACES:-} == true && -n ${CODESPACE_NAME:-} ]] || { echo "Run this inside GitHub Codespaces."; exit 1; }
umask 077
data=/workspaces/.go-sandbox
mkdir -p "$data"
# The Codespaces mount can inherit a default ACL that overrides umask.
chmod 700 "$data"
study="$data/backend-study"
pack="$study/sandbox-course"
db="$data/progress.sqlite"
log="$data/server.log"

if [[ ${1:-} == stop ]]; then
    if [[ -s "$data/server.pid" ]]; then
        pid=$(cat "$data/server.pid")
        if [[ $(readlink "/proc/$pid/exe" || true) == "$data/server" ]]; then
            kill "$pid"
            flock -w 15 "$data/server.lock" true
        fi
    fi
    exit 0
fi
if [[ ${1:-} == serve ]]; then
    "$data/server" -codespaces -course "$pack/course.local.json" -db "$db" &
    pid=$!
    echo "$pid" > "$data/server.pid"
    trap 'kill "$pid" ${watcher:-} 2>/dev/null || true; rm -f "$data/server.pid"' EXIT
    for i in {1..60}; do
        kill -0 "$pid"
        if curl -fsS -H 'X-Local-Sandbox: 1' http://127.0.0.1:8080/api/state >/dev/null 2>&1; then
            python3 scripts/progress.py watch "$db" "$data/automatic" &
            watcher=$!
            wait -n "$pid" "$watcher"
            exit 1
        fi
        sleep 1
    done
    exit 1
fi

exec 9>"$data/setup.lock"
flock -n 9 || { echo 'Setup already running'; exit 0; }
flock -n "$data/server.lock" true || { echo 'Already running'; exit 0; }
export GIT_TERMINAL_PROMPT=0
if [[ ! -d "$study/.git" ]]; then
    git clone --depth=1 --branch main https://github.com/hieuvoq/backend-study.git "$study"
else
    git -C "$study" pull --ff-only origin main
fi
(
    cd "$study"
    python3 sandbox-course/build.py
    python3 learning/build.py
    cp output/pdf/backend-qua-mot-giao-dich.pdf "$pack/course.learning.local.pdf"
    cp output/pdf/backend-through-one-transaction.pdf "$pack/course.en.learning.local.pdf"
)
for i in {1..60}; do
    if docker info >/dev/null 2>&1; then break; fi
    sleep 1
done
docker info >/dev/null
if [[ ! -f web/dist/index.html || ! -f "$data/built" || $(cat "$data/built") != "$(git rev-parse HEAD)" ]]; then
    make setup
    git rev-parse HEAD > "$data/built"
elif ! docker image inspect go-sandbox-runner:v3 >/dev/null 2>&1; then
    make image
fi
go build -o "$data/server" .
nohup flock --nonblock --close "$data/server.lock" bash .devcontainer/start.sh serve 9>&- </dev/null >"$log" 2>&1 &
supervisor=$!
for i in {1..60}; do
    if ! kill -0 "$supervisor" 2>/dev/null; then cat "$log"; exit 1; fi
    if curl -fsS -H 'X-Local-Sandbox: 1' http://127.0.0.1:8080/api/state >/dev/null 2>&1; then
        echo "Use the private port: https://${CODESPACE_NAME}-8080.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
        exit 0
    fi
    sleep 1
done
cat "$log"
exit 1
