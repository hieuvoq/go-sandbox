// Go Sandbox serves one local practice exercise, not a general code executor.
package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"html/template"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

//go:embed index.html
var page string

//go:embed cursor_test.go.txt
var suite string

var view = template.Must(template.New("lesson").Parse(page))

const start = "e.Block > c.Block"
const addr = "127.0.0.1:8080"

type result struct {
	Input, Error string
	Rows         []row
	Passed       int
}
type row struct {
	Name   string
	Pass   bool
	Detail string
}

// Rebuild a closed grammar from known tokens. Never interpolate submitted text.
func predicate(n ast.Expr) (string, bool) {
	switch e := n.(type) {
	case *ast.ParenExpr:
		return predicate(e.X)
	case *ast.BinaryExpr:
		switch e.Op {
		case token.LAND, token.LOR:
			a, ok := predicate(e.X)
			b, valid := predicate(e.Y)
			if ok && valid {
				return "(" + a + " " + e.Op.String() + " " + b + ")", true
			}
		case token.GTR, token.GEQ, token.LSS, token.LEQ, token.EQL, token.NEQ:
			a, b := field(e.X), field(e.Y)
			if a != "" && b != "" {
				return a + " " + e.Op.String() + " " + b, true
			}
		}
	}
	return "", false
}

func field(n ast.Expr) string {
	if p, ok := n.(*ast.ParenExpr); ok {
		return field(p.X)
	}
	s, ok := n.(*ast.SelectorExpr)
	if !ok || (s.Sel.Name != "Index" && s.Sel.Name != "Block") {
		return ""
	}
	v, ok := s.X.(*ast.Ident)
	if !ok || (v.Name != "c" && v.Name != "e") {
		return ""
	}
	return v.Name + "." + s.Sel.Name
}

func run(ctx context.Context, input string) (result, error) {
	r := result{Input: input}
	expr, err := parser.ParseExpr(input)
	body, ok := predicate(expr)
	if err != nil || !ok {
		r.Error = "Compare e.Block, e.Index, c.Block or c.Index. Combine comparisons with && or ||."
		return r, nil
	}
	dir, err := os.MkdirTemp("", "go-cursor-")
	if err != nil {
		return r, err
	}
	defer os.RemoveAll(dir)
	src := strings.Replace(suite, "PREDICATE", body, 1)
	if err = os.WriteFile(filepath.Join(dir, "cursor_test.go"), []byte(src), 0600); err != nil {
		return r, err
	}
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "go", "test", "-count=1", "-json", "cursor_test.go")
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GOWORK=off", "GOPROXY=off", "GOFLAGS=", "GOTOOLCHAIN=local")
	out, runErr := cmd.Output()
	if ctx.Err() != nil {
		return r, ctx.Err()
	}
	details := map[string]string{}
	for _, line := range strings.Split(string(out), "\n") {
		var event struct{ Action, Test, Output string }
		if json.Unmarshal([]byte(line), &event) != nil || event.Test == "" {
			continue
		}
		switch event.Action {
		case "output":
			if i := strings.Index(event.Output, "event="); i >= 0 {
				details[event.Test] = strings.TrimSpace(event.Output[i:])
			}
		case "pass", "fail":
			pass := event.Action == "pass"
			if pass {
				r.Passed++
			}
			r.Rows = append(r.Rows, row{strings.TrimPrefix(event.Test, "Test"), pass, details[event.Test]})
		}
	}
	if len(r.Rows) != strings.Count(suite, "func Test") || (runErr != nil && r.Passed == len(r.Rows)) {
		return r, fmt.Errorf("incomplete test run (%d results): %v", len(r.Rows), runErr)
	}
	return r, nil
}

func lesson(w http.ResponseWriter, req *http.Request) {
	if req.Host != addr {
		http.Error(w, "Use http://"+addr, 400)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
	r := result{Input: start}
	if req.Method == http.MethodPost {
		if req.Header.Get("Origin") != "http://"+addr {
			http.Error(w, "Expected local origin", 403)
			return
		}
		req.Body = http.MaxBytesReader(w, req.Body, 4096)
		if req.ParseForm() != nil || len(req.PostForm.Get("input")) > 400 {
			http.Error(w, "Invalid or oversized expression", 400)
			return
		}
		select {
		case slot <- struct{}{}:
			defer func() { <-slot }()
		default:
			http.Error(w, "A test is already running. Try again shortly.", 429)
			return
		}
		input := req.PostForm.Get("input")
		var err error
		r, err = run(req.Context(), input)
		if err != nil {
			log.Print(err)
			r = result{Input: input, Error: "Test runner unavailable. Check your Go installation and retry."}
		}
	}
	if err := view.Execute(w, r); err != nil {
		log.Print(err)
	}
}

var slot = make(chan struct{}, 1)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", lesson)
	mux.HandleFunc("POST /{$}", lesson)
	server := http.Server{Addr: addr, Handler: mux, ReadTimeout: 5 * time.Second, WriteTimeout: 55 * time.Second, IdleTimeout: 60 * time.Second}
	log.Print("Open http://" + addr)
	log.Fatal(server.ListenAndServe())
}
