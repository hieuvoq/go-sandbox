# Go Sandbox • Vercel validation

23 Dec 2026, UTC+7. The production deployment requires Vercel Authentication. The project is for a single learner. The private progress database is separate from PC and Codespaces. No existing learner database was imported. Production tests used temporary data that was removed after verification.

## Production results

One authenticated HTTP request per row, measured from the client. Each execution used a separate Singapore VM with 2 vCPUs and 4 GB allocated. CPU comes from the stopped session. Memory is the allocated GB multiplied by session hours. Request times include network, VM lifecycle, application and storage overhead. These samples do not predict a latency percentile.

| Action | Observed | Total request | Runner | Active CPU | GB-hours |
| --- | --- | ---: | ---: | ---: | ---: |
| Run Code | 42 and UID 65534 | 13.321 s | 0.652 s | 1.991 s | 0.006628 |
| Run Tests, corrected cursor | 5/5 passed | 12.405 s | 0.768 s | 2.302 s | 0.006099 |
| PostgreSQL with dblink | 17.12, different backend PID, answer 42 | 13.639 s | 0.902 s | 3.868 s | 0.006821 |
| Run Tests, starter cursor | 4/5 as expected, solved flag retained | 12.632 s | — | 2.223 s | 0.006633 |

Verified bilingual roadmap (24 weeks and 300 questions per language), both 15-chapter Learning editions, both PDFs, editor assets, formatting, draft read-back, history, ratings, review schedule and shared VI/EN chapter progress. Invalid ratings returned 400. Cross-origin writes returned 403. Private files were unreachable at public paths. Unauthenticated visitors were redirected to Vercel sign-in. The final redeploy only changed the draft save label. Production workloads above were measured before that text change.

## Direct SDK benchmark

Preparation took 119.891 seconds, including creating the first VM (3.129 s), upload (59.077 s), Docker setup (15.371 s), image build (36.707 s) and snapshot (5.364 s). Keep the 437,196,724-byte runner snapshot while the deployment uses it.

Means over three successful fresh VMs per workload from that snapshot. SDK response time ends at receipt of the result, before cleanup. Each request creates one VM. The [trial data](trials.csv) include the full time through shutdown.

| Workload | Create | Runner | SDK response | Active CPU | GB-hours |
| --- | ---: | ---: | ---: | ---: | ---: |
| Run Code | 1.841 s | 0.674 s | 5.077 s | 2.716 s | 0.005406 |
| Run Tests | 1.388 s | 0.669 s | 4.481 s | 2.635 s | 0.005149 |
| PostgreSQL 17 with dblink | 1.385 s | 0.866 s | 4.922 s | 2.671 s | 0.005669 |

## Usage during setup and validation

Project sessions as of 18:47 UTC+7, including bootstrap, retries, diagnostics and production tests. All 21 were stopped. Compare with [Vercel Sandbox Hobby quotas](https://vercel.com/docs/sandbox/pricing).

| Metric | Observed | Hobby allowance | Share |
| --- | ---: | ---: | ---: |
| Active CPU | 109.053 s | 5 h per month | 0.606% |
| Provisioned memory | 211.013 s × 4 GB = 0.234459 GB-hours | 420 GB-hours per month | 0.056% |
| Creations | 21 | 5,000 per month | 0.420% |
| Snapshot | 0.4372 GB | 15 GB lifetime | 2.915% |

The SDK reported 191,490,825 bytes inbound and 632,845 outbound. These counters do not determine billable data transfer by themselves. Vercel Functions are metered separately. The usage report at 18:48 UTC+7 showed 35 function invocations, 7.69 seconds of function active CPU, 0.02869 GB-hours and 137 CDN requests. Usage reporting can lag. Blob operations, final build and subsequent activity are outside this sample. Check the team usage dashboard for account-wide usage.
