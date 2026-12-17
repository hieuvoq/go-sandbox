package main

import (
	"fmt"
	"go/format"
	"strings"
)

type example struct{ Name, Input, Want string }
type lesson struct {
	ID, Title, Topic, Level, Duration      string
	Task, Theory, Hint, Interview, Starter string
	Cases                                  []example
	Tests                                  string
}

var lessons = []lesson{
	{
		ID: "cursor", Title: "Cursor pagination", Topic: "APIs", Level: "Easy", Duration: "15 min",
		Task:      "Implement After(e, c) to return true only when event e comes strictly after cursor c. Events are ordered by block number, then by log index, both ascending.",
		Theory:    "A cursor identifies the last item returned to a client. A block can contain several events. Moving straight to the next block would skip the remaining logs in the current block.",
		Hint:      "Compare block numbers first. Only compare log indices when the block numbers are equal. The cursor itself must be excluded.",
		Interview: "Which database index supports this order? How would you handle an event that arrives after its position has already been paged past?",
		Starter: `package solution

type Cursor struct {
    Block int
    Index int
}

// After reports whether e follows c in the stream.
func After(e, c Cursor) bool {
    // TODO: handle events in the same block.
    return e.Block > c.Block
}
`,
		Cases: []example{
			{"Later block", "After(Cursor{102, 0}, Cursor{100, 3})", "true"},
			{"Same block, later log", "After(Cursor{100, 7}, Cursor{100, 3})", "true"},
			{"Exact cursor", "After(Cursor{100, 3}, Cursor{100, 3})", "false"},
			{"Earlier log", "After(Cursor{100, 2}, Cursor{100, 3})", "false"},
			{"Older block", "After(Cursor{99, 8}, Cursor{100, 3})", "false"},
		},
	},
	{
		ID: "dedup", Title: "Deduplicate events", Topic: "Maps", Level: "Easy", Duration: "15 min",
		Task:      "Implement Unique(ids) to keep only the first occurrence of each event ID, preserving input order. Nil input should produce a non-nil empty slice.",
		Theory:    "Webhook retries can deliver the same event twice. A set tracks membership, while a separate slice preserves the first delivery order.",
		Hint:      "Use a map keyed by ID. Walk the input once and append to a result initialized with make.",
		Interview: "Where would you store the set if two consumers ran on different servers? What happens after a restart?",
		Starter: `package solution

func Unique(ids []string) []string {
    // TODO: remove repeated deliveries.
    return ids
}
`,
		Cases: []example{
			{"Repeated ID", `Unique([]string{"a", "b", "a"})`, `[]string{"a", "b"}`},
			{"Order", `Unique([]string{"z", "a", "z", "b"})`, `[]string{"z", "a", "b"}`},
			{"Nil input", "Unique(nil)", "[]string{}"},
			{"Empty ID", `Unique([]string{"", "", "b"})`, `[]string{"", "b"}`},
		},
	},
	{
		ID: "batch", Title: "Batch a stream", Topic: "Slices", Level: "Easy", Duration: "20 min",
		Task:      "Implement Batches(ids, size) to split the IDs into ordered groups of at most size elements. Return nil if the input is empty or size is not positive.",
		Theory:    "Batching reduces per-request overhead. A size limit keeps memory use predictable, and a partial final batch ensures that no IDs are lost.",
		Hint:      "Advance by the batch size and clamp the upper bound to the length of the input. Check the size before entering the loop.",
		Interview: "When could retaining a small subslice keep a large allocation alive? Would you copy the data before enqueueing it?",
		Starter: `package solution

func Batches(ids []int, size int) [][]int {
    // TODO: include the last partial batch.
    return nil
}
`,
		Cases: []example{
			{"Partial batch", "Batches([]int{1, 2, 3}, 2)", "[][]int{{1, 2}, {3}}"},
			{"Exact division", "Batches([]int{5, 8}, 1)", "[][]int{{5}, {8}}"},
			{"Large batch", "Batches([]int{1}, 10)", "[][]int{{1}}"},
			{"Empty stream", "Batches(nil, 2)", "[][]int(nil)"},
			{"Zero size", "Batches([]int{1}, 0)", "[][]int(nil)"},
		},
	},
	{
		ID: "checkpoint", Title: "Recover a checkpoint", Topic: "Reliability", Level: "Medium", Duration: "25 min",
		Task:      "Implement Next(start, done) to return the first unprocessed block at or after start. Completed blocks can arrive in any order and may repeat. All heights are nonnegative and below one billion.",
		Theory:    "Committing the maximum observed height can hide gaps. A restartable worker needs the first missing block so that it can replay the incomplete suffix.",
		Hint:      "Collect completed heights in a set. Advance from start while the set contains the current height.",
		Interview: "If the worker crashes between writing results and advancing its checkpoint, which writes must be atomic?",
		Starter: `package solution

func Next(start int, done []int) int {
    // TODO: stop at the first missing block.
    return start
}
`,
		Cases: []example{
			{"Gap", "Next(100, []int{100, 101, 103})", "102"},
			{"Unordered", "Next(7, []int{9, 7, 8})", "10"},
			{"Duplicates", "Next(1, []int{1, 1, 4})", "2"},
			{"Older range", "Next(10, []int{8, 9})", "10"},
			{"Empty range", "Next(0, nil)", "0"},
		},
	},
	{
		ID: "window", Title: "Sliding rate limit", Topic: "Rate limiting", Level: "Medium", Duration: "30 min",
		Task:      "Implement Allow(times, limit) to return one decision per request. Accept at most limit requests in the last 10 seconds, excluding the left endpoint. Times are sorted integer seconds. Rejections do not consume quota. Return an empty slice for no requests.",
		Theory:    "A sliding window keeps accepted timestamps in arrival order. At second 10, an accepted request from second 0 has expired. Requests within the same second are evaluated one by one.",
		Hint:      "Track a head index into a queue of accepted times. Expire old timestamps before deciding whether to append the current one.",
		Interview: "How would multiple API replicas agree on a shared quota? What happens if the quota store is unavailable?",
		Starter: `package solution

func Allow(times []int, limit int) []bool {
    // TODO: count only accepted requests.
    return make([]bool, len(times))
}
`,
		Cases: []example{
			{"Boundary", "Allow([]int{0, 3, 10}, 1)", "[]bool{true, false, true}"},
			{"Burst", "Allow([]int{4, 4, 4}, 2)", "[]bool{true, true, false}"},
			{"Expire several", "Allow([]int{0, 1, 13, 14}, 2)", "[]bool{true, true, true, true}"},
			{"Zero quota", "Allow([]int{0, 5}, 0)", "[]bool{false, false}"},
			{"No requests", "Allow(nil, 1)", "[]bool{}"},
		},
	},
	{
		ID: "merge", Title: "Merge backfill ranges", Topic: "Sorting", Level: "Medium", Duration: "30 min",
		Task:      "Implement Merge(ranges) for inclusive block ranges. Combine overlapping or adjacent ranges and return them sorted by start height. Return nil for empty input. Endpoints are between 0 and one billion, and each range is valid.",
		Theory:    "Several workers may request overlapping backfills. Merging before dispatch avoids fetching the same blocks twice. Two consecutive integer ranges can share one RPC call.",
		Hint:      "Sort by start, then extend the last output range if the next start is at most one past its end. Never shrink the end for a nested range.",
		Interview: "How would a maximum RPC batch size change the final scheduling step?",
		Starter: `package solution

func Merge(ranges [][2]int) [][2]int {
    // TODO: sort and merge adjacent ranges.
    return ranges
}
`,
		Cases: []example{
			{"Overlap", "Merge([][2]int{{1, 4}, {2, 8}})", "[][2]int{{1, 8}}"},
			{"Adjacent", "Merge([][2]int{{4, 8}, {1, 3}})", "[][2]int{{1, 8}}"},
			{"Gap", "Merge([][2]int{{5, 6}, {1, 2}})", "[][2]int{{1, 2}, {5, 6}}"},
			{"Nested", "Merge([][2]int{{2, 9}, {3, 4}})", "[][2]int{{2, 9}}"},
			{"Empty", "Merge(nil)", "[][2]int(nil)"},
		},
	},
	{ID: "play", Title: "Playground", Starter: `package main

import "fmt"

func main() {
    fmt.Println("Hello, Go!")
}
`},
}

func init() {
	for i, l := range lessons {
		if l.ID == "play" {
			continue
		}
		var src strings.Builder
		src.WriteString("package solution\nimport (\"testing\"; \"reflect\")\n")
		for j, c := range l.Cases {
			fmt.Fprintf(&src, `func TestCase%d(t *testing.T) {
 got, want := %s, %s
 if !reflect.DeepEqual(got, want) { t.Errorf("got %%#v, want %%#v", got, want) }
}
`, j+1, c.Input, c.Want)
		}
		tests, err := format.Source([]byte(src.String()))
		if err != nil {
			panic(err)
		}
		lessons[i].Tests = string(tests)
	}
}
