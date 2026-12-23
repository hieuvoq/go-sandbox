# Go Sandbox on Vercel

This directory is separate from the local app and Codespaces. Use a personal project with **Vercel Authentication for All Deployments**. The app is single-user. Granting someone access to that project also grants access to the course, saved code and runner. Keep the study packs, private Blob, snapshots and tokens out of Git. Never deploy the repository root or this folder directly.

See the [benchmark report](RESULTS.md) for measured latency and resource usage.

## Automated deployment

A push to main requests a build in a separate private workflow. The notification job runs without checking out code. Its environment is restricted to main and only holds the dispatch path and a GitHub credential limited to Actions on the receiving repository. A green notification means the build request was accepted. Check the private workflow for the production result.

The private job uses `stage.mjs <empty-directory> --app-only` inside an isolated builder, validates the output, and attaches study files outside this checkout. The application-only output is incomplete until the private job adds the course. The deployment reuses the existing runner snapshot. Changes to the VM image or probe require preparing a compatible snapshot separately.

## Local checks

From the repository root, build the UI and Docker image with `make setup`, then change to `experiments/vercel-runner`. Use Node 22+, npm, Go and Docker Desktop or Linux Docker.

```bash
npm ci
node build.mjs --local
node build.mjs
BUILD_WITH_DOCKER=1 node stage.mjs /path/to/empty-staging-dir /path/to/backend-study/sandbox-course
node smoke.mjs /path/to/empty-staging-dir
```

The local probe compiles with the existing `runner.go` and `lessons.go`. The smoke test exercises the staged Linux backend with a disposable database, the two course editions, both PDFs, draft persistence and real Docker runs. The generated Linux worker contains only the built-in fixtures and the runner. The API sends only the submitted draft and selected test suite to the runner.

## Sandbox experiment

Link a **separate** CLI working folder to the protected project and run `vercel env pull .env.local` there. Supply that file to Node using `--env-file`. Never copy it into the deployment. Check the selected team's plan before starting the experiment.

```bash
node --env-file=/path/to/cli/.env.local benchmark.mjs prepare
node --env-file=/path/to/cli/.env.local benchmark.mjs test 3
```

The prepare step starts a temporary Ubuntu VM, installs Docker, builds runner v3 and saves a filesystem snapshot. The default expiry is one hour. To keep the snapshot for the website set `KEEP_RUNNER=1` **before preparing it**. Snapshot storage counts toward the Hobby limit. Run the test with 1–5 iterations. Each iteration creates three new VMs from the snapshot. No ports are opened. The three workloads exercise stdin and UID 65534, all five cursor tests, and a PostgreSQL 17 dblink query that verifies a different backend PID and the answer 42.

Each line of `results.jsonl` reports a separate session. `createMs` measures the create API call from the client, `dockerMs` measures Docker readiness inside the VM, `runMs` is the Go runner timer, and `responseMs` includes client and transport latency through receipt of the answer. `endToEndMs` also includes shutdown. `cpuMs` and `durationMs` come from the stopped Sandbox session. The memory estimate uses allocated MB / 1024 × session hours. Transfer bytes are session observations and can differ from billable traffic. Missing metrics are unknown, never zero. Sandbox figures exclude Vercel Functions and Blob usage.

## Service

Stage only into a fresh folder outside Git. The staged `public/` directory serves the existing frontend. The Linux executable and bilingual course files live under `private/`, included only in the function. The function uses a separate temporary working directory per request and passes a single API request to the Go backend. Each execution creates a short-lived VM, with egress disabled, then runs the existing restricted container. The process stops the VM in a finally block. No database credentials are passed to the worker.

Use a private Vercel Blob store connected to the project. Initialize `study/progress.sqlite` once from a verified SQLite backup. Never upload a live WAL database or overwrite a newer backup. The function reads directly from the store and conditionally writes using its ETag. It retries conflicts without executing the code twice. This is a personal, low-volume design. Each successful write uploads the database. Keep independent backups and monitor Blob operations. Set `RUNNER_SNAPSHOT_ID` to the prepared snapshot ID in the production environment. Deploy the staged folder only after checking access controls.

Verify anonymous access is blocked, then check API requests through the authenticated domain, including the dblink query and a save followed by a fresh read. There is no automatic sync with a PC or Codespaces database.
