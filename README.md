# Go Sandbox

Practice a backend problem in your browser and get feedback from real Go tests. This first lesson covers cursor pagination across multiple events in the same block.

## Run locally

Install Go 1.22 or newer, then run the following commands.

```sh
git clone https://github.com/hieuvoq/go-sandbox.git
cd go-sandbox
go run .
```

Open [127.0.0.1:8080](http://127.0.0.1:8080) and click **Run tests**. The starter expression passes four of five cases. Use the failing event to refine the predicate. The first run may take longer while Go builds its standard library cache.

The app uses the Go standard library. It needs no database, Docker daemon, browser extension or account. Stop it with Ctrl+C. Answers are kept in the submitted form for the current page only.

## Exercise

The stream is ordered by block and then log index. The first page ends at `100:3`. Decide which events belong after that cursor.

| Event | Include? | Reason |
| --- | --- | --- |
| 102:0 | Yes | Later block |
| 100:7 | Yes | Later log in the same block |
| 100:3 | No | Already returned |
| 100:2 | No | Earlier log |
| 99:8 | No | Earlier block |

Enter the expression after `return`. Use `e.Block`, `e.Index`, `c.Block` and `c.Index` with comparison operators, parentheses, `&&` and `||`. Keep the expression on one line or break after an operator. Think of a sixth case that would expose a shortcut in your solution.

## How it works

[The handler](main.go) parses the expression, rebuilds it from allowed fields and operators, and inserts the result into a fixed [test suite](cursor_test.go.txt). The server runs `go test -json` in a temporary directory and renders individual results. It accepts one run at a time with a 45-second deadline and binds to the loopback address.

This is a single-user local teaching app. It does not provide OS-level isolation or accept arbitrary Go programs. Keep it local. A future full-code editor would need an isolated runner before accepting untrusted submissions.

## Development

```sh
go test -race ./...
go vet ./...
```

[Tests](main_test.go) exercise the form handler, the starter and complete predicates, invalid input and the local origin check. Next steps include additional lessons on deadlines and worker pools, an isolated runner for full functions and local progress tracking.
