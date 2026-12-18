package main

import (
	"database/sql"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestReviewIntervals(t *testing.T) {
	for score, first := range []int{1, 1, 2, 3, 5, 7} {
		if interval(0, score) != first || interval(7, score) != []int{1, 1, 2, 11, 14, 18}[score] {
			t.Fatal(score)
		}
	}
	if interval(78, 5) != 90 {
		t.Fatal("missing maximum interval")
	}
}

func TestReviewSchedule(t *testing.T) {
	path := filepath.Join(t.TempDir(), "progress.sqlite")
	db, err := openStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { db.Close() }()
	c := &course{Slug: "demo", questionIDs: map[string]bool{}, Weeks: []week{{}, {}}}
	for i, id := range []string{"a", "b", "c", "d", "e", "f"} {
		c.Weeks[i/3].Questions = append(c.Weeks[i/3].Questions, question{ID: id})
		c.questionIDs[id] = true
	}
	now := time.Date(2026, 12, 31, 23, 59, 0, 0, time.FixedZone("local", 7*3600))
	check := func(done int, ids string) schedule {
		t.Helper()
		p, err := loadPlan(db, c, now)
		if err != nil || p.Schedule.Done != done || !reflect.DeepEqual(p.Schedule.Queue, strings.Fields(ids)) {
			t.Fatalf("%v: want %d, %s; got %+v (%v)", now, done, ids, p, err)
		}
		return p.Schedule
	}
	rate := func(id string, score int, wantDue string) {
		t.Helper()
		if err := saveRating(db, c.Slug, id, score, now); err != nil {
			t.Fatal(err)
		}
		p, err := loadPlan(db, c, now)
		if err != nil || p.Schedule.Due[id] != wantDue || p.Ratings[id] != score {
			t.Fatal(id, score, p, err)
		}
	}
	check(0, "a b")
	// Old scores have no dates. Keep them due and don't consume new slots.
	if _, err := db.Exec("INSERT INTO ratings VALUES('demo','e',4),('demo','f',0),('demo','removed',1)"); err != nil {
		t.Fatal(err)
	}
	legacy := check(0, "f e a b")
	if len(legacy.Due) != 2 {
		t.Fatal(legacy)
	}
	rate("e", 4, "2027-01-05")
	rate("f", 0, "2027-01-01")
	rate("a", 5, "2027-01-07")
	check(3, "b")
	rate("a", 1, "2027-01-01")
	rate("a", 5, "2027-01-07")
	rate("b", 2, "2027-01-02")
	check(4, "")
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	db, err = openStore(path)
	if err != nil {
		t.Fatal(err)
	}
	check(4, "")
	now = now.Add(time.Minute)
	check(0, "f c d")
	now = now.AddDate(0, 0, 6)
	check(0, "f b e a c d")
	rate("a", 5, "2027-01-25")
	rate("a", 4, "2027-01-21")
	now = now.AddDate(0, 0, 1)
	rate("a", 4, "2027-01-22")
	rate("b", 1, "2027-01-09")
	check(2, "f e c d")
	c.Slug = "other"
	check(0, "a b")
}

func TestRatingRollback(t *testing.T) {
	db, err := openStore(filepath.Join(t.TempDir(), "test.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec("CREATE TRIGGER fail BEFORE INSERT ON review_schedule BEGIN SELECT RAISE(ABORT,'test'); END"); err != nil {
		t.Fatal(err)
	}
	if saveRating(db, "demo", "q", 5, time.Now()) == nil {
		t.Fatal("expected failure")
	}
	var score int
	if err = db.QueryRow("SELECT score FROM ratings").Scan(&score); err != sql.ErrNoRows {
		t.Fatal("partial write", err)
	}
}

func TestLocalSchedule(t *testing.T) {
	db, err := openStore(filepath.Join(t.TempDir(), "test.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	a := app{db: db, course: &course{Slug: "demo", questionIDs: map[string]bool{"item": true},
		Weeks: []week{{Questions: []question{{ID: "item", Answer: "hidden answer"}}}}}}
	h := a.routes("127.0.0.1:8080")
	request := func(method, path string, local bool, want int) string {
		t.Helper()
		req := httptest.NewRequest(method, "http://127.0.0.1:8080/api/course/"+path, strings.NewReader(`{"ID":"item","Score":0}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "http://127.0.0.1:8080")
		if local {
			req.Header.Set("X-Local-Sandbox", "1")
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != want || strings.Contains(w.Body.String(), "hidden answer") || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal(w.Code)
		}
		return w.Body.String()
	}
	request("GET", "schedule", false, 403)
	if !strings.Contains(request("GET", "schedule", true, 200), `"Queue":["item"]`) {
		t.Fatal("missing new item")
	}
	if !strings.Contains(request("POST", "ratings?schedule=1", true, 200), `"Queue":[]`) {
		t.Fatal("stale schedule")
	}
	a.course = nil
	request("GET", "schedule", true, 404)
}
