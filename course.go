package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

type reading struct{ Title, Text string }
type question struct {
	ID, Prompt, Answer, Category, Level, Detail string
	Priority                                    bool
}
type week struct {
	lesson
	Stage, Plan, Review string
	Readings            []reading
	Questions           []question
}
type course struct {
	Slug, Title string
	Weeks       []week
	Rubric      []string
	questionIDs map[string]bool
	english     *course
	guide       *studyGuide
}

var questionKey = regexp.MustCompile("^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
var courseKey = regexp.MustCompile("^[a-z][a-z0-9-]{0,48}$")

// Local data is deliberately separate from the embedded web distribution.
func loadCourse(path string) (*course, error) {
	if path == "" || path == "off" {
		return nil, nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var pack course
	dec := json.NewDecoder(io.LimitReader(f, 12<<20))
	dec.DisallowUnknownFields()
	if err = dec.Decode(&pack); err != nil {
		return nil, err
	}
	if dec.Decode(new(any)) != io.EOF || !courseKey.MatchString(pack.Slug) || pack.Title == "" || len(pack.Weeks) == 0 {
		return nil, errors.New("invalid course metadata")
	}
	if len(pack.Rubric) != 0 && len(pack.Rubric) != 6 {
		return nil, errors.New("provide one label for each score from 0 to 5")
	}
	pack.questionIDs = make(map[string]bool)
	seen := map[string]bool{}
	for i := range pack.Weeks {
		w := &pack.Weeks[i]
		if !courseKey.MatchString(w.ID) || seen[w.ID] || w.Title == "" || w.Stage == "" || w.Task == "" || w.Theory == "" || w.Starter == "" || len(w.Cases) == 0 {
			return nil, fmt.Errorf("invalid or duplicate week %d", i+1)
		}
		seen[w.ID] = true
		for _, q := range w.Questions {
			if !questionKey.MatchString(q.ID) || pack.questionIDs[q.ID] || strings.TrimSpace(q.Prompt) == "" || strings.TrimSpace(q.Answer) == "" {
				return nil, fmt.Errorf("invalid or duplicate question in week %d", i+1)
			}
			pack.questionIDs[q.ID] = true
		}
		if w.Readings == nil {
			w.Readings = []reading{}
		}
		w.ID = "course." + pack.Slug + "." + w.ID
		for _, c := range w.Cases {
			if c.Name == "" || c.Input == "" || c.Want == "" {
				return nil, fmt.Errorf("incomplete case, week %d", i+1)
			}
		}
		suite, err := parser.ParseFile(token.NewFileSet(), "solution_test.go", w.Tests, parser.SkipObjectResolution)
		if err != nil || suite.Name.Name != "solution" {
			return nil, fmt.Errorf("invalid Go suite for week %d", i+1)
		}
		names := map[string]bool{}
		for _, decl := range suite.Decls {
			if fn, ok := decl.(*ast.FuncDecl); ok && fn.Recv == nil {
				names[fn.Name.Name] = true
			}
		}
		for j := range w.Cases {
			if !names[fmt.Sprintf("TestCase%d", j+1)] {
				return nil, fmt.Errorf("week %d is missing test %d", i+1, j+1)
			}
		}
	}
	return &pack, nil
}

func configuredCourse(dir, override string) (*course, error) {
	if override == "" {
		data, err := os.ReadFile(filepath.Join(dir, "course.path"))
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		override = strings.TrimSpace(string(data))
		if !filepath.IsAbs(override) {
			return nil, errors.New("course.path must contain an absolute filename")
		}
	}
	primary, err := loadCourse(override)
	if err != nil || primary == nil || !strings.HasSuffix(override, ".local.json") {
		return primary, err
	}
	primary.loadGuide(override)
	path := strings.TrimSuffix(override, ".local.json") + ".en.local.json"
	en, err := loadCourse(path)
	if errors.Is(err, os.ErrNotExist) {
		return primary, nil
	}
	if err != nil {
		return nil, fmt.Errorf("English pack: %w", err)
	}
	if !primary.compatible(en) {
		return nil, errors.New("English pack does not match the primary course, rebuild both packs")
	}
	en.loadGuide(path)
	primary.english = en
	return primary, nil
}

// Translations share execution, drafts and ratings.
func (c *course) compatible(other *course) bool {
	if c.Slug != other.Slug || len(c.Weeks) != len(other.Weeks) || len(c.Rubric) != len(other.Rubric) {
		return false
	}
	for i, w := range c.Weeks {
		v := other.Weeks[i]
		if w.ID != v.ID || w.Starter != v.Starter || w.Tests != v.Tests || len(w.Cases) != len(v.Cases) || len(w.Questions) != len(v.Questions) || len(w.Readings) != len(v.Readings) {
			return false
		}
		for j, x := range w.Cases {
			if x.Input != v.Cases[j].Input || x.Want != v.Cases[j].Want {
				return false
			}
		}
		for j, q := range w.Questions {
			if q.ID != v.Questions[j].ID || q.Priority != v.Questions[j].Priority {
				return false
			}
		}
	}
	return true
}

func (c *course) items() []lesson {
	if c == nil {
		return nil
	}
	list := make([]lesson, len(c.Weeks))
	for i, w := range c.Weeks {
		list[i] = w.lesson
	}
	return list
}
