package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
)

type readingSource struct{ Label, URL string }
type studyTopic struct {
	Title, Body string
	Sources     []readingSource
	Questions   []string
}
type studyChapter struct {
	ID, Title, Hook, Example, Explain, Ask, Answer string
	Topics                                         []studyTopic
}
type studyGuide struct {
	Intro    []string
	Notes    map[string]json.RawMessage
	Figures  map[string]json.RawMessage
	Slug     string
	Chapters []studyChapter
	Links    map[string][]string
	pdf      []byte
}

func sourceURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Hostname() != "" && u.User == nil
}

func (g *studyGuide) validate(pack *course) error {
	if g.Slug != pack.Slug || len(g.Chapters) == 0 {
		return errors.New("wrong or empty learning guide")
	}
	seen := map[string]bool{}
	chapters := map[string]bool{}
	for _, ch := range g.Chapters {
		if !questionKey.MatchString(ch.ID) || chapters[ch.ID] || ch.Title == "" || len(ch.Topics) == 0 {
			return errors.New("invalid learning chapter")
		}
		chapters[ch.ID] = true
		for _, t := range ch.Topics {
			if t.Title == "" || t.Body == "" || len(t.Sources) == 0 || len(t.Questions) == 0 {
				return errors.New("incomplete learning topic")
			}
			for _, s := range t.Sources {
				if !sourceURL(s.URL) || s.Label == "" {
					return errors.New("invalid topic source")
				}
			}
			for _, id := range t.Questions {
				if !pack.questionIDs[id] || seen[id] || len(g.Links[id]) == 0 {
					return fmt.Errorf("invalid or unsourced question %s", id)
				}
				seen[id] = true
				for _, link := range g.Links[id] {
					if !sourceURL(link) {
						return errors.New("invalid question source")
					}
				}
			}
		}
	}
	return nil
}

func studyFile(name string, limit int64) ([]byte, error) {
	f, err := os.Open(name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if int64(len(data)) > limit {
		return nil, errors.New("learning file too large")
	}
	return data, err
}

// An optional guide must never prevent the original course from opening.
func (c *course) loadGuide(path string) {
	prefix := strings.TrimSuffix(path, ".local.json") + ".learning.local"
	data, err := studyFile(prefix+".json", 4<<20)
	if errors.Is(err, os.ErrNotExist) {
		return
	}
	var g studyGuide
	if err == nil {
		err = json.Unmarshal(data, &g)
	}
	if err == nil {
		err = g.validate(c)
	}
	if err != nil {
		log.Printf("Skipping Learning: %v", err)
		return
	}
	pdf, err := studyFile(prefix+".pdf", 20<<20)
	if err == nil && len(pdf) >= 5 && string(pdf[:5]) == "%PDF-" {
		g.pdf = pdf
	}
	c.guide = &g
}

func (a *app) learning(w http.ResponseWriter, r *http.Request) {
	if a.course == nil || a.course.guide == nil {
		http.NotFound(w, r)
		return
	}
	pack := a.course
	english := pack.english != nil && pack.english.guide != nil
	filename := "learning.pdf"
	switch r.URL.Query().Get("lang") {
	case "", "vi":
	case "en":
		if !english {
			http.NotFound(w, r)
			return
		}
		pack = pack.english
		filename = "learning.en.pdf"
	default:
		http.Error(w, "unsupported learning language", http.StatusBadRequest)
		return
	}
	guide := pack.guide
	if r.URL.Path == "/api/learning/pdf" {
		if len(guide.pdf) == 0 {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", "attachment; filename="+filename)
		_, _ = w.Write(guide.pdf)
		return
	}
	reply(w, map[string]any{"guide": guide, "hasEnglish": english, "hasPDF": len(guide.pdf) > 0}, nil)
}
