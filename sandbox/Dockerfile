FROM golang:1.25-alpine
RUN apk add --no-cache sqlite
ENV GOTOOLCHAIN=local CGO_ENABLED=0 GO111MODULE=off GOPROXY=off GOMAXPROCS=2 HOME=/tmp GOCACHE=/tmp/cache TMPDIR=/tmp
# Bake standard library build artifacts into the image. Each invocation copies
# them to its own tmpfs so no writeable cache survives a submission.
RUN echo 'package warm; import ("testing"; _ "fmt"; _ "time"; _ "context"; _ "strings"; _ "sort"; _ "net/http/httptest"; _ "os/exec"); func TestWarm(t *testing.T) {}' > /tmp/warm_test.go && \
    GOCACHE=/warm go test -vet=off /tmp/warm_test.go && chmod -R a+rX /warm
WORKDIR /tmp
COPY run.sh /usr/local/bin/lesson
USER 65534:65534
ENTRYPOINT ["sh", "/usr/local/bin/lesson"]
