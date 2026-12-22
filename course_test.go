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
	request("course?lang=en", true, 404)
	request("course?lang=de", true, 400)
	pack.Weeks[0].Title = "English title"
	file = filepath.Join(dir, "course.en.local.json")
	write()
	primary := filepath.Join(dir, "course.local.json")
	pack.Weeks[0].Title = entry.Title
	file = primary
	write()
	bilingual, err := configuredCourse(dir, primary)
	if err != nil {
		t.Fatal(err)
	}
	a.course = bilingual
	if !strings.Contains(request("state", true, 200), `"hasEnglish":true`) {
		t.Fatal("English pack not advertised")
	}
	for _, path := range []string{"course", "course?lang=vi", "course?lang=en"} {
		body := request(path, true, 200)
		if strings.Contains(body, "English title") != strings.HasSuffix(path, "=en") || !strings.Contains(body, `"Reviewed":true`) {
			t.Fatalf("%s lost the language or review", path)
		}
	}
	pack.Weeks[0].Cases = append([]example(nil), entry.Cases...)
	pack.Weeks[0].Cases[0].Want = "different"
	write()
	if _, err := configuredCourse(dir, primary); err == nil {
		t.Fatal("accepted translation with different test expectations")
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

func TestQuestionRatings(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "pack.json")
	q := question{ID: "Item1", Prompt: "Sample prompt", Answer: "Sample explanation"}
	entry := week{lesson: lessons[0], Stage: "Example", Questions: []question{q}}
	pack := course{Slug: "sample", Title: "Example", Weeks: []week{entry}}
	load := func() (*course, error) {
		b, err := json.Marshal(pack)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(path, b, 0600); err != nil {
			t.Fatal(err)
		}
		return loadCourse(path)
	}
	c, err := load()
	if err != nil {
		t.Fatal(err)
	}
	second := entry
	second.ID = "other"
	pack.Weeks = append(pack.Weeks, second)
	if _, err := load(); err == nil {
		t.Fatal("duplicate question in another week")
	}
	pack.Weeks[1].Questions = []question{{ID: "Item2", Prompt: "Incomplete"}}
	if _, err := load(); err == nil {
		t.Fatal("accepted missing answer")
	}
	dbPath := filepath.Join(dir, "test.sqlite")
	db, err := openStore(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	a := app{db: db, course: c}
	defer func() { a.db.Close() }()
	h := a.routes("127.0.0.1:8080")
	request := func(route, body string, status int) string {
		method := "GET"
		if body != "" {
			method = "POST"
		}
		req := httptest.NewRequest(method, "http://127.0.0.1:8080/api/"+route, strings.NewReader(body))
		req.Header.Set("X-Local-Sandbox", "1")
		req.Header.Set("Origin", "http://127.0.0.1:8080")
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s got %d want %d", route, w.Code, status)
		}
		return w.Body.String()
	}
	for _, body := range []string{`{"ID":"Item1"}`, `{"ID":"Item1","Score":null}`, `{"ID":"Item1","Score":-1}`, `{"ID":"Item1","Score":6}`, `{"ID":"Item1","Score":1.2}`, `{"ID":"other","Score":3}`} {
		request("course/ratings", body, 400)
	}
	check := func(want string) {
		t.Helper()
		if !strings.Contains(request("course", "", 200), `"ratings":`+want) {
			t.Fatal("expected ratings", want)
		}
	}
	check("{}")
	request("course/ratings", `{"ID":"Item1","Score":0}`, 200)
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := openStore(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	a.db = reopened
	check(`{"Item1":0}`)
	request("course/ratings", `{"ID":"Item1","Score":5}`, 200)
	check(`{"Item1":5}`)
	if state := request("state", "", 200); strings.Contains(state, q.ID) || strings.Contains(state, q.Answer) || strings.Contains(state, "ratings") {
		t.Fatal("private data in state")
	}
	c.Slug = "another"
	check("{}")
	c.Slug = "sample"
	delete(c.questionIDs, q.ID)
	check("{}")
	a.course = nil
	request("course/ratings", `{"ID":"Item1","Score":2}`, 404)
}
