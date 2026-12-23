# Go Sandbox

Practice Go backend exercises in Monaco Editor or run a small program in the Playground. Go Sandbox is a local, single-user app with a Go server, a disposable Docker container per run and SQLite for drafts and progress.

![The cursor pagination exercise in Go Sandbox](docs/practice.png)

## GitHub Codespaces

Open [a new Codespace on main](https://codespaces.new/hieuvoq/go-sandbox) on the 2-core machine. Use a trusted checkout and approve **Contents: read** for the private `hieuvoq/backend-study` repository. This personal setup requires access to that repository. If you only want the built-in lessons, follow the local setup below.

On startup, [the launcher](.devcontainer/start.sh) checks out the course outside the app repository, builds both language editions and copies the published PDFs. It builds the UI, Go server and Docker runner v3, then starts the app on loopback. In **Ports**, check that **8080** is **Private** before opening it in a browser. Keep the port private. GitHub handles sign-in and the server accepts the exact HTTPS origin for this Codespace when started with `-codespaces`.

The application log is `/workspaces/.go-sandbox/server.log`. To retry a failed setup run `bash .devcontainer/start.sh`. Run `make test-docker` to check the Playground, practice tests and PostgreSQL 17 with dblink. Stop the Codespace after studying to conserve compute. Stopped Codespaces still consume storage and can be deleted after inactivity.

### Keep a copy of your progress

The SQLite file includes drafts, run history, interview ratings, review schedules, chapter completions and the last chapter. Older browser-only chapter marks migrate when you open Learning in the original browser with the updated server. Theme and editor preferences stay in browser storage.

The launcher takes a consistent snapshot at startup and checks for changes every five minutes, keeping the last 24 automatic snapshots in `/workspaces/.go-sandbox/automatic`. These survive a container rebuild but **deleting the Codespace deletes its local snapshots**. Save an independent copy outside Git. In the Codespace terminal:

```sh
data=/workspaces/.go-sandbox
python3 scripts/progress.py backup "$data/progress.sqlite" "$data/exports"
```

Download the printed file from the Codespace using **File → Open Folder** on the exports directory or run `gh codespace cp -c NAME remote:/workspaces/.go-sandbox/exports/FILENAME.sqlite .` in a private folder on your own computer. Backups contain plaintext code and output. Keep them out of source control.

To restore, upload your snapshot outside the repository, then run:

```sh
data=/workspaces/.go-sandbox
bash .devcontainer/start.sh stop
python3 scripts/progress.py restore "$data/import.sqlite" "$data/progress.sqlite"
bash .devcontainer/start.sh
```

Restore checks the source and saves the old database under `backups/before-restore` before replacing it. Use one active database at a time. Restore replaces progress and does not merge changes across devices.

## Start

Install Go 1.22 or newer with CGO and a C compiler, Node.js 20 or newer with npm, Make, and Docker with a running local Linux engine. On macOS, start Docker Desktop first.

```sh
git clone https://github.com/hieuvoq/go-sandbox.git
cd go-sandbox
make setup
make run
```

Open [127.0.0.1:8080](http://127.0.0.1:8080). Use the numeric address, as the server checks the host and origin. To change the port or use a separate database, run `go run . -port 8081 -db ./practice.sqlite`. Stop with Ctrl+C.

Setup builds the runner, downloads dependencies and bundles the UI. After setup, the app runs without a CDN or an external API. Rebuild the UI with `make ui` after editing the frontend, then restart Go. Run `make image` after changing the Dockerfile or runner script. If the image is missing or Docker is stopped, drafts and lessons still work. Click the Docker indicator to check again.

## Practice

Choose **Lessons** to switch between cursor pagination, event deduplication, batching, checkpoint recovery, sliding window rate limiting and merging backfill ranges. Open **Learn** for the concept and interview follow-up. **History** shows the last 20 saved runs for the selected lesson. Open a run to review its code and output, or restore it into the editor.

1. Edit the full solution file. Keep the supplied package name and function signature. The test file is read-only.
2. Run tests with **Ctrl+Enter** or **Cmd+Enter**. The starter cursor code passes four of five cases. Inspect the failing input, adjust the comparison and run again.
3. A passing run marks the lesson solved. Later experiments and resetting the draft preserve that achievement. These checks are for practice, not tamper-proof grading.

In **Playground**, write a single-file Go program with `package main`. Provide optional standard input and select **Run code**. Output includes compiler diagnostics and stderr. The braces button formats code with the host Go formatter. The programs and tests themselves only execute in Docker.

## Data and limits

The default database is `go-sandbox/progress.sqlite` inside the OS user configuration folder, typically `~/Library/Application Support` on macOS. The startup log prints its path. SQLite stores code, stdin, run output and timestamps in plain text. Avoid entering secrets. Drafts autosave after a brief pause. Wait for **Saved locally** before closing. The last selected lesson and editor preferences use browser storage. Use one tab per course to avoid conflicting draft edits.

Each run uses the Go 1.25 standard library with CGO and module downloads disabled, so the race detector is not available inside the runner. The app sends fixed filenames through stdin, with no host directory or Docker socket mounted inside. The container runs as UID 65534, with no network, a read-only root, a disposable 384 MiB tmpfs, all capabilities dropped and no new privileges. Limits are 2 CPUs, 768 MiB RAM, 96 processes, 64 KiB source, 16 KiB input and 96 KiB runner output. Only one run is active at a time. The host allows 18 seconds including compilation. Practice tests also have a four-second test timeout.

Keep the server on loopback. Use the app for your own practice. Do not expose it as a multi-user execution service. See the Docker documentation for [run options](https://docs.docker.com/reference/cli/docker/container/run/) and [resource constraints](https://docs.docker.com/engine/containers/resource_constraints/).

## Development

```sh
make test          # Go tests with race detection, then go vet
make test-docker   # Live container tests, including compilation errors and output limit
```

- [lessons.go](lessons.go) defines lessons and builds the test suite from examples.
- [runner.go](runner.go) and [sandbox](sandbox) run programs and collect test events.
- [store.go](store.go) handles SQLite. [main.go](main.go) serves the API and embedded UI.
- [web/src](web/src) contains the frontend. [The build](web/build.mjs) packages Monaco, its worker, Lucide icons and local fonts. Generated assets stay outside Git.

## Optional local roadmap

To upgrade an existing installation, run `make image ui` and restart. `make prune` removes the older v1 and v2 runner images.

The v3 runner includes the SQLite CLI and PostgreSQL 17 with the `dblink` extension. A test that needs PostgreSQL runs `pg-start`, which copies a prepared cluster into the run's tmpfs and starts it in about 0.2 seconds. It listens only on the Unix socket in `/tmp` and accepts the user `lab` without a password. Use `psql -h /tmp -U lab`, and create a database per case for isolation; new databases already have `dblink`, so one script can drive a second session to show lock waits and serialization failures. The server and its data disappear with the container. Tests that do not call `pg-start` pay nothing.

Run `go run . -course /absolute/path/to/course.local.json` to enable **Roadmap**. For a persistent setting, put the absolute filename on one line in `go-sandbox/course.path` under the OS user configuration folder. Restart after changing the file. Use `go run . -course off` to ignore this setting. With no configuration, the app offers the built-in lessons and Playground.

Select a week to open its exercise. **Learn** includes the plan, readings and a self-review checkbox. **Continue** resumes the last unfinished week or jumps to the first week still needing a passing run or review. SQLite tracks the two milestones separately.

### Course format

Use a trusted JSON file under 12 MiB. See [course.go](course.go), [lessons.go](lessons.go) and [the loader test](course_test.go) for the schema.

- Set `Slug`, `Title` and an ordered `Weeks` array. Keep the slug and each unique week `ID` stable to retain progress. Use lowercase letters, digits and hyphens, starting with a letter, up to 49 characters.
- Each week has `ID`, `Stage`, `Title`, `Theory`, `Task`, `Starter`, `Tests` and `Cases`. Optional fields are `Topic`, `Level`, `Duration`, `Hint`, `Interview`, `Plan`, `Review` and `Readings` (an array of objects with `Title` and `Text`).
- Supply Go files in `package solution`. Each case contains display strings `Name`, `Input` and `Want`. Define matching Go tests `TestCase1`, `TestCase2` and so on, in order.

Keep the course outside this repository, the web bundle and Docker build context. The browser receives the pack, including tests, from the local server. Keep reference answers separate. Any local client able to access the API can read course data. There is no sign-in or encryption at rest. Only use the private, authenticated Codespaces port described above for remote access. Never expose the app publicly.

### Interview practice

A week can also include a `Questions` array. Each item requires a stable course-wide `ID`, a `Prompt` and an `Answer`. Use 1–64 letters (ASCII), digits, hyphens or underscores, starting with a letter or digit. Optional fields are `Category`, `Level`, `Detail` (extended reading) and `Priority` (boolean). A course can provide a `Rubric` array of six labels in score order.

Select **Interview** in Roadmap for the whole course, or **Interview practice** on a week's Problem or Learn tab. Answer aloud or use the scratchpad, reveal the answer and rate yourself from 0 to 5. The **Needs work** filter selects scores below 3. Unrated questions are separate and excluded from the average.

Scratchpad text stays in page memory until reload. SQLite keeps the latest score under the course slug and question ID, independent of code results and weekly reviews. Reassigning a question to another week preserves its score. Keep prompts, answers and readings in the external pack.

### Daily review

Open **Roadmap → Review today**. Select the date heading to see today's questions or a weekday to preview scheduled reviews in the next seven days. **Today** includes overdue questions, questions due now and up to two new ones in course order. **Due now** excludes new ones. The forecast counts scheduled reviews only. Rate a card anywhere to update its date. The daily counter counts distinct cards rated today.

The scheduler uses local calendar dates. A first score of 0, 1, 2, 3, 4 or 5 schedules the next review in 1, 1, 2, 3, 5 or 7 days respectively. Subsequent scores of 3–5 multiply the previous due interval by 1.5, 2 or 2.5, rounded up, with the first interval as a minimum and 90 days as a maximum. Scores below 3 restart at the short interval. Early reviews and same-day edits recalculate from the same base without an extra growth step.

Existing scores without a review date are due immediately. Unrated cards stay available in the weekly list and do not become overdue. SQLite updates the score and review date together. The app refreshes the plan on a date change or on return after sleep. No background service or external calendar is required.

### Bilingual Roadmap

For a private Vietnamese course named `course.local.json`, place an optional
`course.en.local.json` alongside it and restart the server. Use **VI / EN** in
the header or Roadmap to switch content. The browser remembers the choice.
The server checks that both packs share the same lesson and question IDs,
starter code, tests and expected results. Both views use the same local progress.
Keep course files outside this repository.

### Study mode and optional Learning guide

Lessons open in a full-width Learn view. Choose Problem to edit a solution,
or open Playground directly. Theme stays in the browser. Reading progress is saved to SQLite and cached in this
browser. The Go editor follows the light or dark theme. The daily recall
queue still starts with a question so it does not reveal the answer.

For an external `course.local.json`, place optional `course.learning.local.json`
and `course.learning.local.pdf` next to it. Restart the server to reload.
The JSON uses the same slug and question IDs. Each chapter contains a title,
hook, topics, a worked example and a self-check. Each topic names question IDs
and HTTPS sources. A separate links map associates question IDs with further
reading. The notes map uses the original week IDs. Set optional on a note to
let a weekly review complete that week without running the coding exercise.
The PDF is optional. Guide files are served only through the local API and
are never embedded in the app. Open `/?learning=` to resume the guide or
supply a chapter or question ID in the query.

#### Bilingual Learning

Place `course.en.learning.local.json` and its optional `course.en.learning.local.pdf`
next to the Vietnamese guide and the corresponding course packs. Use matching
chapter IDs, topic order, question IDs and simulation controls in both editions.
Learning and Roadmap share the browser language preference. The reader keeps
the current chapter, expanded questions, completion marks and simulation inputs
when switching. The PDF button downloads the selected edition. With only a
Vietnamese guide, the reader can still open without the language switch.
