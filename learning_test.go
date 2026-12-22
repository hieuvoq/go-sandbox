package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLearningGuide(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "guide.local.json")
	c := &course{Slug: "sample", questionIDs: map[string]bool{"A1": true}}
	handler := (&app{course: c}).routes("127.0.0.1:8080")
	get := func(path string, local bool, status int) string {
		t.Helper()
		req := httptest.NewRequest("GET", "http://127.0.0.1:8080/api/learning"+path, nil)
		if local {
			req.Header.Set("X-Local-Sandbox", "1")
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != status || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s: %d", path, w.Code)
		}
		return w.Body.String()
	}
	c.loadGuide(file)
	get("", true, 404)
	const link = "https://go.dev/doc/"
	topic := studyTopic{Title: "One", Body: "private", Sources: []readingSource{{Label: "Docs", URL: link}}, Questions: []string{"A1"}}
	g := studyGuide{Slug: c.Slug, Chapters: []studyChapter{{ID: "a", Title: "Example", Topics: []studyTopic{topic}}}, Links: map[string][]string{"A1": {link}}}
	write := func() {
		data, err := json.Marshal(g)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(filepath.Join(dir, "guide.learning.local.json"), data, 0600); err != nil {
			t.Fatal(err)
		}
		c.loadGuide(file)
	}
	write()
	get("", false, 403)
	get("/pdf", true, 404)
	if !strings.Contains(get("", true, 200), "private") {
		t.Fatal("missing lesson")
	}
	if err := os.WriteFile(filepath.Join(dir, "guide.learning.local.pdf"), []byte("%PDF-sample"), 0600); err != nil {
		t.Fatal(err)
	}
	write()
	get("/pdf", false, 403)
	if get("/pdf", true, 200) != "%PDF-sample" {
		t.Fatal("wrong PDF")
	}
	get("?lang=en", true, 404)
	get("?lang=fr", true, 400)
	get("/pdf?lang=en", false, 403)
	en := *c.guide
	en.Intro = []string{"English edition"}
	en.pdf = []byte("%PDF-english")
	c.english = &course{guide: &en}
	if strings.Contains(get("?lang=vi", true, 200), "English edition") ||
		!strings.Contains(get("?lang=en", true, 200), "English edition") ||
		!strings.Contains(get("", true, 200), `"hasEnglish":true`) {
		t.Fatal("incorrect language selection")
	}
	if get("/pdf?lang=en", true, 200) != "%PDF-english" || get("/pdf?lang=vi", true, 200) != "%PDF-sample" {
		t.Fatal("incorrect PDF language")
	}
	g.Links["A1"] = []string{"javascript:alert(1)"}
	if g.validate(c) == nil {
		t.Fatal("accepted unsafe URL")
	}
	g.Links["A1"] = []string{link}
	g.Chapters[0].Topics[0].Questions = []string{"A2"}
	if g.validate(c) == nil {
		t.Fatal("accepted unknown question")
	}
}
