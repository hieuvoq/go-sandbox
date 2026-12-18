package main

import (
	"database/sql"
	"sort"
	"time"
)

const dailyNew = 2

type schedule struct {
	Today string
	Due   map[string]string
	Queue []string
	Done  int
}

type studyPlan struct {
	Ratings  map[string]int `json:"ratings"`
	Schedule schedule       `json:"schedule"`
}

// Weak recall restarts the interval. Successful reviews grow it in proportion
// to the interval that was due, rounded up to a whole calendar day.
func interval(base, score int) int {
	switch score {
	case 0, 1:
		return 1
	case 2:
		return 2
	default:
		first := [...]int{3, 5, 7}
		return min(90, max(first[score-3], (base*score+1)/2))
	}
}

func saveRating(db *sql.DB, slug, id string, score int, now time.Time) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	today := now.Format(time.DateOnly)
	var due, last, introduced string
	var base, days int
	err = tx.QueryRow(`
        SELECT coalesce(s.due,''),coalesce(s.reviewed,''),coalesce(s.introduced,''),
               coalesce(s.base_days,0),coalesce(s.days,0)
        FROM ratings r LEFT JOIN review_schedule s USING(course,question)
        WHERE r.course=? AND r.question=?`, slug, id).Scan(&due, &last, &introduced, &base, &days)
	if err == sql.ErrNoRows {
		introduced = today
	} else if err != nil {
		return err
	}
	// Early practice and same-day score edits don't earn another growth step.
	if last != today && due <= today {
		base = days
	}
	days = interval(base, score)
	due = now.AddDate(0, 0, days).Format(time.DateOnly)
	if _, err = tx.Exec("INSERT OR REPLACE INTO ratings(course,question,score) VALUES(?,?,?)", slug, id, score); err != nil {
		return err
	}
	if _, err = tx.Exec(`INSERT OR REPLACE INTO review_schedule
        (course,question,introduced,reviewed,due,base_days,days) VALUES(?,?,?,?,?,?,?)`,
		slug, id, introduced, today, due, base, days); err != nil {
		return err
	}
	return tx.Commit()
}

func loadPlan(db *sql.DB, c *course, now time.Time) (studyPlan, error) {
	today := now.Format(time.DateOnly)
	scores := make(map[string]int)
	plan := schedule{Today: today, Due: make(map[string]string), Queue: []string{}}
	rows, err := db.Query(`SELECT r.question,r.score,coalesce(s.due,?),coalesce(s.introduced,''),coalesce(s.reviewed,'')
        FROM ratings r LEFT JOIN review_schedule s USING(course,question) WHERE r.course=?`, today, c.Slug)
	if err != nil {
		return studyPlan{}, err
	}
	defer rows.Close()
	slots := dailyNew
	for rows.Next() {
		var id, due, introduced, last string
		var score int
		if err := rows.Scan(&id, &score, &due, &introduced, &last); err != nil {
			return studyPlan{}, err
		}
		if !c.questionIDs[id] {
			continue
		}
		scores[id] = score
		plan.Due[id] = due
		if introduced == today {
			slots--
		}
		if last == today {
			plan.Done++
		}
	}
	if err = rows.Err(); err != nil {
		return studyPlan{}, err
	}

	var fresh []string
	for _, w := range c.Weeks {
		for _, q := range w.Questions {
			if !c.questionIDs[q.ID] {
				continue
			}
			if due, ok := plan.Due[q.ID]; ok {
				if due <= today {
					plan.Queue = append(plan.Queue, q.ID)
				}
			} else if len(fresh) < slots {
				fresh = append(fresh, q.ID)
			}
		}
	}
	// For equal dates, work on the weakest answers first, then use course order.
	sort.SliceStable(plan.Queue, func(i, j int) bool {
		a, b := plan.Queue[i], plan.Queue[j]
		if plan.Due[a] != plan.Due[b] {
			return plan.Due[a] < plan.Due[b]
		}
		return scores[a] < scores[b]
	})
	plan.Queue = append(plan.Queue, fresh...)
	return studyPlan{Ratings: scores, Schedule: plan}, nil
}
