#!/bin/sh
set -eu
umask 077
tar -xf -
cp -R /warm cache
if [ "$1" = "play" ]; then
    exec go run main.go < stdin.txt
fi
exec go test -vet=off -timeout=4s -count=1 -json solution.go solution_test.go
