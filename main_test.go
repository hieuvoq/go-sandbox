package main

import (
	"context"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestLesson(t *testing.T) {
	for _, tc := range []struct {
		input string
		pass  string
	}{
		{start, "4/5"},
		{"e.Block > c.Block || (e.Block == c.Block && e.Index > c.Index)", "5/5"},
	} {
		form := url.Values{"input": {tc.input}}
		req := httptest.NewRequest("POST", "http://"+addr+"/", strings.NewReader(form.Encode()))
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		req.Header.Set("Origin", "http://"+addr)
		w := httptest.NewRecorder()
		lesson(w, req)
		if w.Code != 200 || !strings.Contains(w.Body.String(), tc.pass) {
			t.Fatalf("want %s, got %s", tc.pass, w.Body.String())
		}
		if tc.input == start && !strings.Contains(w.Body.String(), "event=100:7") {
			t.Fatal("missing counterexample")
		}
	}
}

func TestInvalidInput(t *testing.T) {
	for _, s := range []string{"", "e.Block >", "e.Other == c.Index", "f()", "true", "e.Index + c.Index"} {
		got, err := run(context.Background(), s)
		if err != nil || got.Error == "" || len(got.Rows) != 0 {
			t.Errorf("unexpected result for %q", s)
		}
	}
}

func TestLocalOnly(t *testing.T) {
	req := httptest.NewRequest("POST", "http://"+addr+"/", nil)
	w := httptest.NewRecorder()
	lesson(w, req)
	if w.Code != 403 {
		t.Fatal(w.Code)
	}
}
