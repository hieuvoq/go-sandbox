.PHONY: setup image ui run test test-docker prune

setup: image
	npm ci --no-fund --no-audit
	npm run build
	go mod download

image:
	docker build -t go-sandbox-runner:v3 ./sandbox

ui:
	npm run build

run:
	go run .

test:
	go test -race ./...
	go vet ./...

test-docker:
	TEST_DOCKER=1 go test -count=1 -v ./...

prune:
	docker image rm go-sandbox-runner:v1 go-sandbox-runner:v2 2>/dev/null || true
