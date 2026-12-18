package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalProgress(t *testing.T) {
	path := filepath.Join(t.TempDir(), "progress.sqlite")
	db, err := openStore(path)
	if err != nil {
		t.Fatal(err)
	}
	a := app{db, func(_ context.Context, _ lesson, d draft) (result, error) { return result{Pass: d.Code == "pass"}, nil }, make(chan struct{}, 1), nil}
	h := a.routes("127.0.0.1:8080")
	request := func(action, code, origin string, status int) {
		d, _ := json.Marshal(draft{Code: code})
		req := httptest.NewRequest("POST", "http://127.0.0.1:8080/api/cursor/"+action, strings.NewReader(string(d)))
		req.Header.Set("Origin", origin)
		req.Header.Set("X-Local-Sandbox", "1")
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s: %d %s", action, w.Code, w.Body.String())
		}
	}
	origin := "http://127.0.0.1:8080"
	request("save", "x", "", 403)
	request("run", "pass", "http://localhost:8888", 403)
	request("format", "package solution\nfunc (", origin, 400)
	request("save", strings.Repeat("x", 65537), origin, 400)
	request("save", "draft", origin, 200)
	request("run", "pass", origin, 200)
	request("run", "fail", origin, 200)
	db.Close()
	db, err = openStore(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	p, err := snapshot(db, lessons)
	if err != nil || !p["cursor"].Solved || p["cursor"].Attempts != 2 || p["cursor"].Draft.Code != "draft" || p["batch"].Solved {
		t.Fatal(p, err)
	}
	list, err := history(db, "cursor")
	if err != nil || len(list) != 2 || list[0].Draft.Code != "fail" {
		t.Fatal(list, err)
	}
}

func TestDocker(t *testing.T) {
	if os.Getenv("TEST_DOCKER") != "1" {
		t.Skip("set TEST_DOCKER=1 to run containers")
	}
	check := func(l lesson, d draft, pass bool, expected string) {
		t.Helper()
		r, err := execute(context.Background(), l, d)
		if err != nil || r.Pass != pass || !strings.Contains(r.Output, expected) {
			t.Fatalf("%s: %+v %v", l.ID, r, err)
		}
		t.Log(l.ID, r.Millis, r.Cases)
	}
	for _, l := range lessons[:len(lessons)-1] {
		check(l, draft{Code: l.Starter}, false, "FAIL")
	}
	l := lessons[0]
	check(l, draft{Code: strings.Replace(l.Starter, "e.Block > c.Block", "e.Block > c.Block || e.Block == c.Block && e.Index > c.Index", 1)}, true, "PASS")
	check(l, draft{Code: "package solution\nfunc Bad("}, false, "solution.go")
	play := lessons[len(lessons)-1]
	check(play, draft{Code: `package main
import ("fmt";"os")
func main(){var s string;fmt.Scan(&s);fmt.Println(s,os.Getuid())}`, Stdin: "local"}, true, "local 65534")
	check(play, draft{Code: `package main
import ("os";"fmt")
func main(){err:=os.WriteFile("/usr/local/unexpected",[]byte("hello"),0600);fmt.Println(err!=nil)}`}, true, "true")
	check(play, draft{Code: `package main
import "fmt"
func main(){for {fmt.Println("repeated line")}}`}, false, "Output exceeded")
	check(play, draft{Code: `package main
import ("fmt";"os/exec")
func main(){
	if out, err := exec.Command("pg-start").CombinedOutput(); err != nil { fmt.Println(string(out)); return }
	out, err := exec.Command("psql", "-XAtq", "-h", "/tmp", "-U", "lab", "-d", "template1", "-c",
		"SELECT current_setting('server_version_num')::int/10000, extname FROM pg_extension WHERE extname='dblink'").CombinedOutput()
	fmt.Print(string(out), err)
}`}, true, "17|dblink")
}

func TestReportDoesNotTreatMissingTestsAsSuccess(t *testing.T) {
	states, output := testReport(`{"Action":"output","Output":"Hello"}
{"Action":"pass","Test":"TestCase1"}
{"Action":"skip","Test":"TestCase2"}
{"Action":"pass"}`, 3)
	if output != "Hello" || states[0] != "pass" || states[1] != "" || states[2] != "" {
		t.Fatal(states, output)
	}
}
