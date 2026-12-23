package main

import (
	"context"
	"database/sql"
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"go/format"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

//go:embed web/dist
var assets embed.FS

type app struct {
	db     *sql.DB
	runner func(context.Context, lesson, draft) (result, error)
	busy   chan struct{}
	course *course
}

func reply(w http.ResponseWriter, data any, err error) {
	if err != nil {
		log.Print(err)
		http.Error(w, "Could not access local progress.", 500)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(data)
}

func (a *app) api(w http.ResponseWriter, r *http.Request) {
	var l lesson
	items := lessons
	private := strings.HasPrefix(r.PathValue("id"), "course.")
	if private {
		items = a.course.items()
	}
	for _, item := range items {
		if item.ID == r.PathValue("id") {
			l = item
			break
		}
	}
	if l.ID == "" {
		http.NotFound(w, r)
		return
	}
	if r.Method == "GET" {
		h, err := history(a.db, l.ID)
		reply(w, h, err)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 512<<10)
	if private && r.PathValue("action") == "review" {
		var data struct{ Done bool }
		if json.NewDecoder(r.Body).Decode(&data) != nil {
			http.Error(w, "Invalid review", 400)
			return
		}
		_, err := a.db.Exec("INSERT OR REPLACE INTO reviews VALUES(?,?)", l.ID, data.Done)
		reply(w, data.Done, err)
		return
	}
	var d draft
	if json.NewDecoder(r.Body).Decode(&d) != nil || len(d.Code) > 64<<10 || len(d.Stdin) > 16<<10 {
		http.Error(w, "Use at most 64 KiB of code and 16 KiB of input.", 400)
		return
	}
	switch r.PathValue("action") {
	case "format":
		src, err := format.Source([]byte(d.Code))
		if err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		reply(w, string(src), nil)
	case "save":
		reply(w, true, save(a.db, l.ID, d))
	case "run":
		select {
		case a.busy <- struct{}{}:
			defer func() { <-a.busy }()
		default:
			http.Error(w, "Another run is active. Try again shortly.", 429)
			return
		}
		output, err := a.runner(r.Context(), l, d)
		if err != nil {
			log.Print(err)
			http.Error(w, "Runner unavailable. Start Docker and run make image in the project directory.", 503)
			return
		}
		entry, err := record(a.db, l.ID, d, output)
		reply(w, entry, err)
	default:
		http.NotFound(w, r)
	}
}

func (a *app) rate(w http.ResponseWriter, r *http.Request) {
	if a.course == nil {
		http.NotFound(w, r)
		return
	}
	var data struct {
		ID    string
		Score *int
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1024))
	if err != nil || json.Unmarshal(body, &data) != nil || !a.course.questionIDs[data.ID] || data.Score == nil || *data.Score < 0 || *data.Score > 5 {
		http.Error(w, "Invalid question or score", http.StatusBadRequest)
		return
	}
	now := time.Now()
	err = saveRating(a.db, a.course.Slug, data.ID, *data.Score, now)
	if err == nil && r.URL.Query().Get("schedule") == "1" {
		plan, err := loadPlan(a.db, a.course, now)
		reply(w, plan, err)
		return
	}
	reply(w, *data.Score, err)
}

func (a *app) routes(addr string) http.Handler {
	return a.handler(addr, "")
}

func (a *app) handler(addr, remote string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/state", func(w http.ResponseWriter, r *http.Request) {
		p, err := snapshot(a.db, lessons)
		reply(w, map[string]any{"lessons": lessons, "progress": p, "hasCourse": a.course != nil, "hasLearning": a.course != nil && a.course.guide != nil, "hasEnglish": a.course != nil && a.course.english != nil}, err)
	})
	mux.HandleFunc("GET /api/learning", a.learning)
	mux.HandleFunc("GET /api/learning/pdf", a.learning)
	mux.HandleFunc("GET /api/course/reading", a.reading)
	mux.HandleFunc("POST /api/course/reading", a.reading)
	mux.HandleFunc("POST /api/course/ratings", a.rate)
	mux.HandleFunc("GET /api/course/schedule", func(w http.ResponseWriter, r *http.Request) {
		if a.course == nil {
			http.NotFound(w, r)
			return
		}
		plan, err := loadPlan(a.db, a.course, time.Now())
		reply(w, plan, err)
	})
	mux.HandleFunc("GET /api/course", func(w http.ResponseWriter, r *http.Request) {
		if a.course == nil {
			http.NotFound(w, r)
			return
		}
		p, err := snapshot(a.db, a.course.items())
		if err != nil {
			reply(w, nil, err)
			return
		}
		plan, err := loadPlan(a.db, a.course, time.Now())
		pack := a.course
		switch r.URL.Query().Get("lang") {
		case "", "vi":
		case "en":
			if pack.english == nil {
				http.Error(w, "English course unavailable", http.StatusNotFound)
				return
			}
			pack = pack.english
		default:
			http.Error(w, "unsupported course language", http.StatusBadRequest)
			return
		}
		reply(w, map[string]any{"course": pack, "progress": p, "ratings": plan.Ratings, "schedule": plan.Schedule}, err)
	})
	mux.HandleFunc("GET /api/docker", func(w http.ResponseWriter, r *http.Request) { reply(w, dockerReady(r.Context()), nil) })
	mux.HandleFunc("GET /api/{id}/history", a.api)
	mux.HandleFunc("POST /api/{id}/{action}", a.api)
	dist, _ := fs.Sub(assets, "web/dist")
	mux.Handle("GET /", http.FileServerFS(dist))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		if strings.HasPrefix(r.URL.Path, "/api/") && (r.Header.Get("X-Local-Sandbox") != "1" || (r.Header.Get("Sec-Fetch-Site") != "" && r.Header.Get("Sec-Fetch-Site") != "same-origin")) {
			http.Error(w, "Local requests only", 403)
			return
		}
		if !allowedRequest(r, addr, remote) {
			http.Error(w, "Use http://"+addr, 403)
			return
		}

		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
		mux.ServeHTTP(w, r)
	})
}

func main() {
	port := flag.Int("port", 8080, "loopback port")
	path := flag.String("db", "", "SQLite file (default: user config directory)")
	coursePath := flag.String("course", "", "external course JSON file or off")
	cloud := flag.Bool("codespaces", false, "allow this Codespace's private forwarded HTTPS origin")
	flag.Parse()
	var remote string
	if *cloud {
		host, err := codespaceHost(*port)
		if err != nil {
			log.Fatal(err)
		}
		remote = host
	}
	config, err := os.UserConfigDir()
	if err != nil {
		log.Fatal(err)
	}
	dir := filepath.Join(config, "go-sandbox")
	c, err := configuredCourse(dir, *coursePath)
	if err != nil {
		log.Fatalf("Local course unavailable (%v). Use -course off to run without it.", err)
	}
	if *path == "" {
		if err = os.MkdirAll(dir, 0700); err != nil {
			log.Fatal(err)
		}
		*path = filepath.Join(dir, "progress.sqlite")
	}
	db, err := openStore(*path)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	a := app{db: db, runner: execute, busy: make(chan struct{}, 1), course: c}
	server := http.Server{Addr: addr, Handler: a.handler(addr, remote), ReadTimeout: 10 * time.Second, WriteTimeout: 35 * time.Second, IdleTimeout: 60 * time.Second}
	log.Printf("http://%s · %s", addr, *path)
	log.Fatal(server.ListenAndServe())
}
