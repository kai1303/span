# Software Factory worker benchmark

## Summary

Across five runs per machine, remote verification cut median wall time by 10.9% and MacBook CPU time by 91.4%. The first remote run was the slowest of all ten. A larger project, a different network or a longer model turn can change the result substantially.

| Measure | Local MacBook Pro | Mac mini over SSH |
| --- | ---: | ---: |
| Median elapsed, including setup and replay | 7.923 s | 7.060 s |
| Slowest elapsed | 9.036 s | 9.454 s |
| Median CPU time on the MacBook | 7.245 s | 0.620 s |
| Median Git check | 19 ms | 11 ms |
| Median Node check | 445 ms | 194 ms |
| Median Cargo check | 961 ms | 798 ms |
| Median browser check | 5,585 ms | 4,685 ms |
| Successful runs | 5/5 | 5/5 |
| Returned recordings | 20 | 20 |

The coordinator replayed each patch against its original base. All ten runs produced tree `fa3dfbb545898c4e87f02b131cf9f5a7b6009d3b`. The workload covered 12 Node test files, 128 Rust tests, and a Chromium button interaction recorded in light and dark modes on desktop and mobile. Each run used a fresh synthetic checkout and the same deterministic change. No model calls entered the timed comparison.

## Method

The coordinator was an eight-core M1 Pro with 32 GB of memory and Node 25.2.1. The worker was a 14-core M4 Pro with 48 GB and Node 24.22.1. Both used Rust 1.98.1, Playwright 1.66.1 and the debug build of the same backend. Existing background services kept running. Node versions, warmed caches, background load and network conditions were uncontrolled.

Elapsed time uses a monotonic clock around each complete CLI process. Remote timing includes SSH, the Git pack and recording transfer. MacBook CPU time is the delta in user plus system seconds from Python's `resource.getrusage(resource.RUSAGE_CHILDREN)` around the same command. It covers accounted local child processes, excludes the worker and other services, and can miss detached descendants. The result measures laptop offload. It cannot establish total energy, tokens, or end-to-end ticket savings.

A separate Mini probe sampled the worker process tree 29 times with `ps`. The highest aggregate resident memory observed was 1,100 MiB. Short-lived children can be missed and RSS can count shared pages more than once.

| Sample in execution order | Mode | Elapsed seconds | MacBook CPU seconds |
| ---: | --- | ---: | ---: |
| 1 | Remote | 9.454 | 0.648 |
| 2 | Local | 9.036 | 7.313 |
| 3 | Local | 7.764 | 7.059 |
| 4 | Remote | 6.754 | 0.568 |
| 5 | Local | 7.588 | 6.837 |
| 6 | Remote | 7.065 | 0.576 |
| 7 | Remote | 7.060 | 0.620 |
| 8 | Local | 7.923 | 7.245 |
| 9 | Local | 8.397 | 7.540 |
| 10 | Remote | 6.994 | 0.646 |

## Reproduce

Follow [worker setup](factory.md#remote-worker-on-macos) first. From the repository root, run the following commands in the configured shell.

```sh
python3 - <<'PY'
import resource, subprocess, time
def cpu():
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    return usage.ru_utime + usage.ru_stime
for mode in 'remote local local remote local remote remote local local remote'.split():
    used, start = cpu(), time.monotonic()
    subprocess.run(['backend/target/debug/workspace-api', '--factory-benchmark', mode], check=True)
    print(mode, 'elapsed', round(time.monotonic() - start, 3), 'CPU', round(cpu() - used, 3), flush=True)
PY
```

The CLI also prints its own internal duration, which excludes some setup and final replay. Use the outer elapsed time for comparison.

## Codex smoke test

The optional command below uses the worker's signed-in Codex account and consumes tokens. It creates a temporary button task and exercises Coding, Testing and Review. It creates no product ticket or pull request.

```sh
backend/target/debug/workspace-api --factory-benchmark smoke
```

One measured run completed in 29.019 seconds with three turns, four browser recordings, verified evidence and a local Git checkpoint. This smoke test used a direct brief and bypassed the Intake UI and live ticket database. It provides a functional check only.

## Coordinator read latency

The unchanged Factory board route was sampled directly through the running API and ClickHouse. Timings include reading the complete HTTP response over loopback. Each row covers sequential GET requests over a reused connection. A miss is a response taking at least 200 ms.

| Board and condition | Requests | Median ms | p95 ms | Max ms | Misses |
| --- | ---: | ---: | ---: | ---: | ---: |
| Populated, before | 20 | 138.48 | 167.45 | 298.97 | 1 |
| Populated, warm after | 20 | 130.91 | 256.64 | 469.77 | 2 |
| Empty, before | 20 | 19.35 | 24.95 | 28.02 | 0 |
| Empty, warm after | 20 | 27.05 | 94.03 | 128.69 | 0 |

During startup the first three timed populated reads also missed the target, with a maximum of 4,337 ms. The populated board contained eight saved runs and returned about 1.44 MB. No Factory job ran during these reads. This measures local board loading separately from execution on the Mini. No mutating endpoints were exercised against live tickets.

## Recovery checks

A second connection received a busy response while the worker was occupied. Disconnecting the SSH child during a separate synthetic verification caused the coordinator to report failure. Two seconds later the Mini had no leftover job directory or worker process, and a fresh connection acquired the lock. All 26 existing containers were still running and macOS reported zero swap usage at that check.
