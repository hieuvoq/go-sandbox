package main

import (
	"net/http/httptest"
	"testing"
)

func TestCodespaceBoundary(t *testing.T) {
	t.Setenv("CODESPACES", "true")
	t.Setenv("GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN", "app.github.dev")
	t.Setenv("CODESPACE_NAME", "quiet-lab-abc")
	host, err := codespaceHost(8080)
	if err != nil || host != "quiet-lab-abc-8080.app.github.dev" {
		t.Fatal(host, err)
	}
	const addr = "127.0.0.1:8080"
	for _, tc := range []struct {
		remote, host, origin string
		want                 bool
	}{
		{"", addr, "http://" + addr, true},
		{"", host, "https://" + host, false},
		{"", addr, "https://" + host, false},
		{host, host, "https://" + host, true},
		{host, addr, "https://" + host, true},
		{host, "localhost:8080", "https://" + host, true},
		{host, host, "http://" + host, false},
		{host, host, "", false},
		{host, "other-8080.app.github.dev", "https://" + host, false},
		{host, host, "https://other-8080.app.github.dev", false},
		{host, host, "https://" + host + ".example.org", false},
	} {
		req := httptest.NewRequest("POST", "http://"+tc.host+"/api/play/run", nil)
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Forwarded-Host", host)
		req.Header.Set("X-Forwarded-Proto", "https")
		if allowedRequest(req, addr, tc.remote) != tc.want {
			t.Errorf("unexpected decision for %+v", tc)
		}
	}
	req := httptest.NewRequest("POST", "http://localhost:8080/api/play/run", nil)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://localhost:8080")
	req.Header.Set("X-Forwarded-Host", host)
	req.Header.Set("X-Forwarded-Proto", "https")
	if !allowedRequest(req, addr, host) || allowedRequest(req, addr, "") {
		t.Fatal("tunnel origin handling")
	}
	req.Header.Set("X-Forwarded-Proto", "http")
	if allowedRequest(req, addr, host) {
		t.Fatal("insecure tunnel")
	}
	req.Header.Set("X-Forwarded-Proto", "https")
	req.Header.Set("X-Forwarded-Host", "other-8080.app.github.dev")
	if allowedRequest(req, addr, host) {
		t.Fatal("wrong tunnel")
	}
	t.Setenv("GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN", "example.org")
	if _, err := codespaceHost(8080); err == nil {
		t.Fatal("unexpected forwarding domain")
	}
}
