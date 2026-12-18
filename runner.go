package main

import (
	"archive/tar"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"strings"
	"time"
)

const image = "go-sandbox-runner:v3"
const runLimit = 18 * time.Second
const outputLimit = 96 << 10

type result struct {
	Pass   bool
	Output string
	Cases  []string
	Millis int64
}

type limitedOutput struct {
	buf      bytes.Buffer
	stop     context.CancelFunc
	overflow bool
}

func (o *limitedOutput) Write(p []byte) (int, error) {
	n := len(p)
	if space := outputLimit - o.buf.Len(); n > space {
		p = p[:space]
		o.overflow = true
		o.stop()
	}
	o.buf.Write(p)
	return n, nil
}

func bundle(l lesson, d draft) (*bytes.Buffer, error) {
	files := map[string]string{"solution.go": d.Code, "solution_test.go": l.Tests}
	if l.ID == "play" {
		files = map[string]string{"main.go": d.Code, "stdin.txt": d.Stdin}
	}
	buf := new(bytes.Buffer)
	tw := tar.NewWriter(buf)
	for name, content := range files {
		if err := tw.WriteHeader(&tar.Header{Name: name, Mode: 0600, Size: int64(len(content))}); err != nil {
			return nil, err
		}
		if _, err := tw.Write([]byte(content)); err != nil {
			return nil, err
		}
	}
	return buf, tw.Close()
}

func dockerReady(ctx context.Context) bool {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	return exec.CommandContext(ctx, "docker", "image", "inspect", image).Run() == nil
}

func execute(ctx context.Context, l lesson, d draft) (result, error) {
	start := time.Now()
	ctx, stop := context.WithTimeout(ctx, runLimit)
	defer stop()
	src, err := bundle(l, d)
	if err != nil {
		return result{}, err
	}
	var id [12]byte
	if _, err = rand.Read(id[:]); err != nil {
		return result{}, err
	}
	name := fmt.Sprintf("go-lesson-%x", id)
	cmd := exec.CommandContext(ctx, "docker", "run", "-i", "--rm", "--pull=never", "--name", name,
		"--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges",
		"--user=65534:65534", "--pids-limit=96", "--cpus=2", "--memory=768m", "--memory-swap=768m",
		"--tmpfs=/tmp:rw,exec,nosuid,nodev,size=384m,mode=1777", "--log-driver=none",
		image, l.ID)
	out := &limitedOutput{stop: stop}
	cmd.Stdin = src
	cmd.Stdout = out
	cmd.Stderr = out
	cmd.WaitDelay = 2 * time.Second
	err = cmd.Run()
	r := result{Millis: time.Since(start).Milliseconds()}
	if ctx.Err() != nil {
		// Killing the CLI alone does not reliably stop the container.
		clean, done := context.WithTimeout(context.Background(), 4*time.Second)
		defer done()
		_ = exec.CommandContext(clean, "docker", "rm", "-f", name).Run()
		if out.overflow {
			r.Output = "Output exceeded 96 KiB. Execution stopped."
		} else {
			r.Output = "Execution stopped or timed out (18s limit)."
		}
		return r, nil
	}
	var exit *exec.ExitError
	if err != nil && (!errors.As(err, &exit) || exit.ExitCode() == 125 || exit.ExitCode() == 126 || exit.ExitCode() == 127) {
		return result{}, fmt.Errorf("docker: %w: %.500s", err, out.buf.String())
	}
	if l.ID == "play" {
		r.Pass = err == nil
		r.Output = out.buf.String()
	} else {
		r.Cases, r.Output = testReport(out.buf.String(), len(l.Cases))
		r.Pass = err == nil
		for _, state := range r.Cases {
			r.Pass = r.Pass && state == "pass"
		}
	}
	if !r.Pass && r.Output == "" {
		r.Output = "The program stopped before producing a complete result."
	}
	return r, nil
}

func testReport(raw string, count int) ([]string, string) {
	statuses := make([]string, count)
	var b strings.Builder
	for _, line := range strings.Split(raw, "\n") {
		var e struct{ Action, Test, Output string }
		if json.Unmarshal([]byte(line), &e) != nil {
			if line != "" {
				b.WriteString(line + "\n")
			}
			continue
		}
		if e.Action == "output" || e.Action == "build-output" {
			b.WriteString(e.Output)
		}
		if e.Action == "pass" || e.Action == "fail" {
			for i := range statuses {
				if e.Test == fmt.Sprintf("TestCase%d", i+1) {
					statuses[i] = e.Action
				}
			}
		}
	}
	return statuses, b.String()
}
