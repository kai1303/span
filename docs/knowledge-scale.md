[← Knowledge extraction](agents.md#knowledge-extraction)

# Testing large knowledge graphs

Run these commands from the repository root. The fixture uses synthetic tasks, services, deployments, GitHub Flow history and up to 300 already reviewed statements. It never reads or imports a personal workspace.

```sh
npm run build
fixtures=$(mktemp -d)
DUMP_DIR="$fixtures" node tests/knowledge-scale.mjs
node tests/knowledge-scale-agent.mjs
node tests/knowledge-scale-browser.mjs 10000
node tests/knowledge-scale-preview.mjs 10000 5373
```

The benchmark writes seven JSON files in the temporary directory. Omit `DUMP_DIR` to run without saving files. The browser check accepts 2000, 5000 or 10000 changes. Set `BRAVE_PATH` if Brave is installed outside the default macOS path.

Open the [read-only preview](http://127.0.0.1:5373/?role=em#/knowledge) or [download the fixture](http://127.0.0.1:5373/fixture.json) while the last command is running. Stop it with Ctrl+C. The preview rejects workspace writes. Open Agent with Control+J to inspect the retrieved graph path and excerpts locally. The preview never contacts a model.

## Check the retrieved evidence

Try asking “Did REQ-00001 ship to production?” and repeat with the other identifiers below. Only 50 changes have a full requirement and QA trail, with six approved statements each. The remaining changes have structured records, including tasks, GitHub history and deployments. Missing evidence cannot prove that a change never shipped.

| Requirement | Expected evidence |
| --- | --- |
| REQ-00001 | payments#1001 passed QA and deployed to production |
| REQ-10000 | notifications#11000 passed QA and deployed to staging |
| REQ-01225 | catalog#2225 failed QA and has no successful deployment link |
| REQ-09999 | No matching requirement, even though the graph contains a Production node |

The optional live check sends only a synthetic question and retrieved context to your signed-in Codex account through the isolated Rust API. It needs local ClickHouse, the release API binary and port 5188. With `DUMP_DIR` set it saves the returned answers and the exact evidence in `agent-results.json`.

```sh
PATH="$HOME/.cargo/bin:$PATH" cargo build --locked --release --manifest-path backend/Cargo.toml
LIVE_CODEX=1 DUMP_DIR="$fixtures" node tests/knowledge-scale-agent.mjs
```

## Sample measurements

Each cell shows median / p95 milliseconds from 20 samples after two warmups. Fresh builds and edits include the search index. Edits alternate one task’s status or owner. The Agent column measures preparing evidence for a named requirement with an existing snapshot and freshly copied claims. Browser rendering, network requests, live ingestion and model time are separate.

| Changes | Nodes | Links | Fresh build | Status edit | Owner edit | Agent evidence |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 214 | 326 | 0.9 / 1.4 | 0.3 / 0.3 | 0.4 / 0.9 | 0.2 / 0.4 |
| 50 | 854 | 1,475 | 3.1 / 4.5 | 1.0 / 2.8 | 1.1 / 3.1 | 0.4 / 0.5 |
| 250 | 1,854 | 3,219 | 6.9 / 10.2 | 1.4 / 1.8 | 1.9 / 2.6 | 0.6 / 0.7 |
| 1,000 | 5,604 | 9,755 | 41.1 / 136.3 | 4.4 / 7.9 | 7.0 / 18.2 | 1.4 / 2.8 |
| 2,000 | 10,604 | 18,469 | 111.6 / 148.5 | 14.5 / 24.3 | 19.8 / 34.1 | 3.4 / 13.2 |
| 5,000 | 25,604 | 44,611 | 232.3 / 402.4 | 31.4 / 55.0 | 58.4 / 92.7 | 7.9 / 27.9 |
| 10,000 | 50,604 | 88,183 | 503.0 / 738.8 | 56.5 / 81.5 | 118.7 / 216.0 | 11.6 / 27.3 |

At 50,604 nodes the 180-node ring showed all nine populated domains and 170 connections. All visible nodes had a connection. Choosing the visible subset took 33.2 ms at the median. A separate live test took 421 ms to prepare the first question and 9–26 ms for the remaining questions. The four model responses took 3.7–7.1 seconds each.

Snapshots are scoped to a mounted view or Agent. The index assumes immutable workspace and integration inputs. It compares incoming evidence on every request. Record edits recheck visibility, update affected entries and search text, and rebuild the record relationship index when connections change. Changed claims, monitoring, service or document inputs, GitHub linkage and time boundaries that activate releases trigger full projection. These samples measure local work on synthetic data. They do not measure extraction accuracy or storage throughput.
