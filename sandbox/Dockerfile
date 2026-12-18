FROM golang:1.25-alpine
RUN apk add --no-cache sqlite postgresql17 postgresql17-contrib
ENV GOTOOLCHAIN=local CGO_ENABLED=0 GO111MODULE=off GOPROXY=off GOMAXPROCS=2 HOME=/tmp GOCACHE=/tmp/cache TMPDIR=/tmp
# Bake standard library build artifacts into the image. Each invocation copies
# them to its own tmpfs so no writeable cache survives a submission.
RUN echo 'package warm; import ("testing"; _ "fmt"; _ "time"; _ "context"; _ "strings"; _ "sort"; _ "net/http/httptest"; _ "os/exec"); func TestWarm(t *testing.T) {}' > /tmp/warm_test.go && \
    GOCACHE=/warm go test -vet=off /tmp/warm_test.go && chmod -R a+rX /warm
# A ready PostgreSQL cluster. pg-start copies it into the run's tmpfs; nothing
# listens on TCP and the copy disappears with the container.
RUN install -d -o 65534 -g 65534 /pgtemplate
COPY pg-start /usr/local/bin/pg-start
USER 65534:65534
RUN initdb -D /pgtemplate -U lab --auth=trust --no-sync -E UTF8 --locale=C >/dev/null && \
    printf "listen_addresses=''\nunix_socket_directories='/tmp'\nfsync=off\nsynchronous_commit=off\nfull_page_writes=off\nshared_buffers=16MB\nmax_connections=20\nautovacuum=off\n" >> /pgtemplate/postgresql.conf && \
    pg_ctl -D /pgtemplate -l /tmp/init.log -w -s start && \
    for db in template1 postgres; do psql -X -q -h /tmp -U lab -d $db -c 'CREATE EXTENSION dblink'; done && \
    pg_ctl -D /pgtemplate -w -s stop && rm -f /tmp/init.log
WORKDIR /tmp
COPY run.sh /usr/local/bin/lesson
ENTRYPOINT ["sh", "/usr/local/bin/lesson"]
