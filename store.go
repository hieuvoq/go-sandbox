package main

import (
	"database/sql"
	"encoding/json"
	"time"

	_ "github.com/mattn/go-sqlite3"
)

type draft struct{ Code, Stdin string }
type attempt struct {
	ID     int64
	At     time.Time
	Draft  draft
	Result result
}
type progress struct {
	Draft            *draft
	Solved, Reviewed bool
	Attempts         int
}

func openStore(path string) (*sql.DB, error) {
	db, err := sql.Open("sqlite3", path+"?_busy_timeout=5000&_journal_mode=WAL")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`
 CREATE TABLE IF NOT EXISTS ratings(
 course TEXT NOT NULL, question TEXT NOT NULL, score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 5),
 PRIMARY KEY(course, question));
 CREATE TABLE IF NOT EXISTS reviews(lesson TEXT PRIMARY KEY, done INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS drafts(lesson TEXT PRIMARY KEY, code TEXT NOT NULL, stdin TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, lesson TEXT NOT NULL, created INTEGER NOT NULL,
 code TEXT NOT NULL, stdin TEXT NOT NULL, passed INTEGER NOT NULL, output TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS runs_by_lesson ON runs(lesson, id DESC);`)
	if err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func save(db *sql.DB, id string, d draft) error {
	_, err := db.Exec("INSERT OR REPLACE INTO drafts VALUES(?,?,?)", id, d.Code, d.Stdin)
	return err
}

func record(db *sql.DB, id string, d draft, r result) (attempt, error) {
	a := attempt{At: time.Now().UTC(), Draft: d, Result: r}
	data, err := json.Marshal(r)
	if err != nil {
		return a, err
	}
	res, err := db.Exec("INSERT INTO runs(lesson,created,code,stdin,passed,output) VALUES(?,?,?,?,?,?)",
		id, a.At.UnixMilli(), d.Code, d.Stdin, r.Pass, string(data))
	if err == nil {
		a.ID, err = res.LastInsertId()
	}
	return a, err
}

func history(db *sql.DB, id string) ([]attempt, error) {
	rows, err := db.Query("SELECT id,created,code,stdin,output FROM runs WHERE lesson=? ORDER BY id DESC LIMIT 20", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []attempt{}
	for rows.Next() {
		var a attempt
		var at int64
		var data []byte
		if err = rows.Scan(&a.ID, &at, &a.Draft.Code, &a.Draft.Stdin, &data); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(data, &a.Result); err != nil {
			return nil, err
		}
		a.At = time.UnixMilli(at).UTC()
		list = append(list, a)
	}
	return list, rows.Err()
}

func snapshot(db *sql.DB, lessons []lesson) (map[string]progress, error) {
	out := map[string]progress{}
	for _, l := range lessons {
		var p progress
		var d draft
		err := db.QueryRow("SELECT code,stdin FROM drafts WHERE lesson=?", l.ID).Scan(&d.Code, &d.Stdin)
		if err == nil {
			p.Draft = &d
		} else if err != sql.ErrNoRows {
			return nil, err
		}
		if err = db.QueryRow("SELECT count(*),coalesce(max(passed),0) FROM runs WHERE lesson=?", l.ID).Scan(&p.Attempts, &p.Solved); err != nil {
			return nil, err
		}
		if err = db.QueryRow("SELECT coalesce((SELECT done FROM reviews WHERE lesson=?),0)", l.ID).Scan(&p.Reviewed); err != nil {
			return nil, err
		}
		out[l.ID] = p
	}
	return out, nil
}

func saveRating(db *sql.DB, slug, id string, score int) error {
	_, err := db.Exec("INSERT OR REPLACE INTO ratings(course,question,score) VALUES(?,?,?)", slug, id, score)
	return err
}

func ratings(db *sql.DB, c *course) (map[string]int, error) {
	scores := make(map[string]int)
	rows, err := db.Query("SELECT question,score FROM ratings WHERE course=?", c.Slug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var score int
		if err := rows.Scan(&id, &score); err != nil {
			return nil, err
		}
		if c.questionIDs[id] {
			scores[id] = score
		}
	}
	return scores, rows.Err()
}
