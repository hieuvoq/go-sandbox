package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestExternalCourse(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "external.json")
	entry := week{lesson: lessons[0], Stage: "Example", Plan: "Example plan", Review: "Explain your answer"}
	pack := course{Slug: "demo", Title: "Example", Weeks: []week{entry}}
	write := func() {
		data, err := json.Marshal(pack)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(file, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	write()
	if v, err := configuredCourse(dir, ""); err != nil || v != nil {
		t.Fatal("must opt in")
	}
	if err := os.WriteFile(filepath.Join(dir, "course.path"), []byte(file), 0600); err != nil {
		t.Fatal(err)
	}
	c, err := configuredCourse(dir, "")
	if err != nil {
		t.Fatal(err)
	}
	if c.Weeks[0].ID != "course.demo.cursor" {
		t.Fatal("missing namespace")
	}
	db, err := openStore(filepath.Join(dir, "test.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	a := app{db: db, course: c}
	h := a.routes("127.0.0.1:8080")
	request := func(path string, local bool, want int) string {
		method := "GET"
		if strings.HasSuffix(path, "review") {
			method = "POST"
		}
		req := httptest.NewRequest(method, "http://127.0.0.1:8080/api/"+path, strings.NewReader(`{"Done":true}`))
		req.Header.Set("Origin", "http://127.0.0.1:8080")
		req.Header.Set("Content-Type", "application/json")
		if local {
			req.Header.Set("X-Local-Sandbox", "1")
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s: %d", path, w.Code)
		}
		return w.Body.String()
	}
	request("course", false, 403)
	if strings.Contains(request("state", true, 200), entry.Plan) {
		t.Fatal("course contents in public state")
	}
	request("course.demo.cursor/review", true, 200)
	if !strings.Contains(request("course", true, 200), `"Reviewed":true`) {
		t.Fatal("missing review")
	}
	a.course = nil
	request("course", true, 404)
	request("course.demo.cursor/history", true, 404)
	if strings.Contains(request("state", true, 200), "course.demo.") {
		t.Fatal("unexpected private progress")
	}
	pack.Weeks = append(pack.Weeks, entry)
	write()
	if _, err = loadCourse(file); err == nil {
		t.Fatal("duplicate week")
	}
}

// Optional author check. The app never loads reference answers.
func TestCourseDocker(t *testing.T) {
	file := os.Getenv("TEST_COURSE")
	if file == "" {
		t.Skip("provide TEST_COURSE and TEST_ANSWERS")
	}
	c, err := loadCourse(file)
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(os.Getenv("TEST_ANSWERS"))
	if err != nil {
		t.Fatal(err)
	}
	var refs map[string]string
	if err = json.Unmarshal(data, &refs); err != nil {
		t.Fatal(err)
	}
	for _, w := range c.Weeks {
		t.Run(w.ID, func(t *testing.T) {
			ref := refs[strings.TrimPrefix(w.ID, "course."+c.Slug+".")]
			for _, example := range []struct {
				code string
				pass bool
			}{{w.Starter, false}, {ref, true}} {
				r, err := execute(context.Background(), w.lesson, draft{Code: example.code})
				if err != nil || r.Pass != example.pass || len(r.Cases) != len(w.Cases) {
					t.Fatalf("runner: %v: %.500s", err, r.Output)
				}
				for _, state := range r.Cases {
					if state == "" {
						t.Fatalf("missing case: %.500s", r.Output)
					}
				}
			}
		})
	}
}
