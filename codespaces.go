package main

import (
	"fmt"
	"net/http"
	"os"
	"regexp"
	"strings"
)

// Only the explicit Codespaces launcher opts in. Never infer an origin from
// forwarding headers, which may have been supplied by the caller.
func codespaceHost(port int) (string, error) {
	name := os.Getenv("CODESPACE_NAME")
	domain := os.Getenv("GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN")
	if os.Getenv("CODESPACES") != "true" || !regexp.MustCompile("^[a-z0-9][a-z0-9-]*$").MatchString(name) || domain != "app.github.dev" {
		return "", fmt.Errorf("expected GitHub Codespaces environment on app.github.dev")
	}
	return fmt.Sprintf("%s-%d.%s", name, port, domain), nil
}

func allowedRequest(r *http.Request, addr, remote string) bool {
	origin := r.Header.Get("Origin")
	if r.Method == http.MethodPost && (origin == "" || r.Header.Get("Content-Type") != "application/json") {
		return false
	}
	if r.Host == addr && (origin == "" || origin == "http://"+addr) {
		return true
	}
	if remote == "" || (origin != "" && origin != "https://"+remote) {
		return false
	}
	// Codespaces can replace Host with the tunnel's local destination.
	return r.Host == remote || r.Host == addr || r.Host == "localhost:"+strings.TrimPrefix(addr, "127.0.0.1:")
}
