package main

import (
	"database/sql"
	"encoding/json"
	"net/http"
)

type readingProgress struct {
	Last string
	Done []string
}

func (a *app) reading(w http.ResponseWriter, r *http.Request) {
	if a.course == nil || a.course.guide == nil {
		http.NotFound(w, r)
		return
	}
	slug := a.course.Slug
	var p readingProgress
	if r.Method == http.MethodGet {
		var data string
		err := a.db.QueryRow("SELECT progress FROM reading WHERE course=?", slug).Scan(&data)
		if err == sql.ErrNoRows {
			reply(w, nil, nil)
			return
		}
		if err == nil {
			err = json.Unmarshal([]byte(data), &p)
		}
		reply(w, p, err)
		return
	}
	valid := map[string]bool{}
	for _, ch := range a.course.guide.Chapters {
		valid[ch.ID] = true
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10)).Decode(&p) != nil || !valid[p.Last] {
		http.Error(w, "Invalid reading position", 400)
		return
	}
	for _, id := range p.Done {
		if !valid[id] {
			http.Error(w, "Unknown or duplicate chapter", 400)
			return
		}
		delete(valid, id)
	}
	data, err := json.Marshal(p)
	if err == nil {
		_, err = a.db.Exec("INSERT OR REPLACE INTO reading(course,progress) VALUES(?,?)", slug, string(data))
	}
	reply(w, true, err)
}
