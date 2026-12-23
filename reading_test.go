package main

import (
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestReadingProgress(t *testing.T) {
	db, err := openStore(filepath.Join(t.TempDir(), "reading.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	c := &course{Slug: "sample", guide: &studyGuide{Chapters: []studyChapter{{ID: "a"}, {ID: "b"}}}}
	h := (&app{db: db, course: c}).routes("127.0.0.1:8080")
	request := func(method, body string, status int) string {
		t.Helper()
		req := httptest.NewRequest(method, "http://127.0.0.1:8080/api/course/reading", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "http://127.0.0.1:8080")
		req.Header.Set("X-Local-Sandbox", "1")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatal(w.Code, w.Body.String())
		}
		return strings.TrimSpace(w.Body.String())
	}
	const state = `{"Last":"b","Done":["a"]}`
	request("POST", state, 200)
	request("POST", `{"Last":"b","Done":["a","a"]}`, 400)
	request("POST", `{"Last":"unknown"}`, 400)
	if request("GET", "", 200) != state {
		t.Fatal("changed reading progress")
	}
	c.Slug = "second"
	if request("GET", "", 200) != "null" {
		t.Fatal("other course progress")
	}
}
