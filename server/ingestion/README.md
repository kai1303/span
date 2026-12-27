# Personal ingestion

One local ClickHouse database holds all durable state. Source and stream identify a feed and its cursor. They do not represent separate workspaces. The application owns its editable records in `workspace_em.changes`. The ingestion code reads this log and writes only `workspace_em.ingest_*`. Example records and the application's metadata row are excluded.

## Run

Use the project’s Node 24+ environment. Start the local ClickHouse server with `npm run db` if it is offline. Open the app once on a fresh install to initialize its source table. From the repository root run

```sh
node server/ingestion/cli.mjs init
node server/ingestion/cli.mjs sync
node server/ingestion/cli.mjs status
node server/ingestion/cli.mjs summary
```

`init` is safe to repeat. `sync` imports personal records once. `watch` performs that sync immediately and once per minute until stopped. One CLI writer runs at a time, guarded by a local socket on 127.0.0.1 port 18124. The watcher releases the guard between syncs. Run one writer process when embedding the library. There is no public HTTP ingestion endpoint or remote service.

## Import

Use `node server/ingestion/cli.mjs import SOURCE STREAM < changes.jsonl` with one JSON object per line. A sample envelope is shown below. Substitute real IDs before importing. Imported rows are available to server-side queries. They do not overwrite the dashboard's editable records.

```jsonl
{"id":"person-v1","version":1,"at":1781260800000,"payload":{"type":"record","id":"person_7","data":{"kind":"person","title":"Sam"}}}
{"id":"alias-v1","version":1,"at":1781260800000,"payload":{"type":"identity","id":"gh_812","data":{"personId":"person_7"}}}
{"id":"pr42-review-9","version":1,"at":1781260800000,"payload":{"type":"activity","id":"gh_review_9","data":{"kind":"review","title":"Approved PR 42","actorId":"gh_812","projectId":"payments","status":"approved"}}}
{"id":"risk-v1","version":1,"at":1781260800000,"payload":{"type":"record","id":"risk_6","data":{"kind":"risk","title":"Delayed rollout","owner":"person_7","projectId":"payments"}}}
{"id":"risk-v2","version":2,"at":1781347200000,"payload":{"type":"record","id":"risk_6","data":null}}
```

- The outer ID is an immutable delivery ID, unique per feed. The inner ID is the stable object ID. Use provider-prefixed IDs for external objects and aliases. Keep each object in one owning stream. Reuse existing personal IDs when linking an activity to a project or person.
- Use increasing integer versions per object, Unix milliseconds for `at`, and a complete snapshot per update. A null data field retires that object. Use one activity ID per distinct occurrence to count events independently.
- The dashboard's record schema in `server/input.ts` defines accepted fields. The ingestion model fills record defaults and accepts typed activities, identity links and relationship edges. A person alias resolves at read time, including for historical activities. Never use a display name as an ID.
- A CLI import commits batches of up to 40 events. Correct invalid input and restart the file. Previously committed deliveries are skipped. Reusing a delivery ID with different content fails.

## Add a source

Implement `Connector` from `model.ts`. Supply a stable source name, stream, positive mapper version, a deterministic map function and a readPage method. Return at most 40 raw events, an opaque advancing cursor and a done flag. Only a terminal empty page may repeat its input cursor. Honor the abort signal. Mark temporary provider errors with `retryable: true`. The runner performs up to three retries with backoff. Do not place tokens in cursors, event IDs or raw payloads.

Use `pipeline(query).sync(connector)` for pull sources. Use `pipeline(query).push(source, batch)` after checking the provider signature in a trusted server adapter. Push and replay never change pull cursors.

The runner stores the raw payload before mapping. A failed page leaves the last successful cursor in place. Correct the mapper, increment its version when outputs change and use `pipeline(query).replay(connector)` to reprocess raw events. Replay cannot change an event's entity ID or type. The CLI supports `replay` for personal records and `replay SOURCE STREAM` for the standard JSON import. A retry can physically insert the same event twice after a lost acknowledgement. Current-state views select one version and prevent double counting.

## Read and verify

The three tables are `ingest_raw`, `ingest_history` and `ingest_runs`. Raw and mapped history retain prior content, including retired objects, for replay. The status command reports the latest operation and failure stage without returning private payloads or cursor values.

Use `ingest_records` for dashboard records, `ingest_relationships` for typed links, `ingest_identities` for alias resolution and `ingest_activities` for current activities. `ingest_daily` counts activities by UTC day, kind, source, person, project and status. `ingest_attention` lists open risks, pending decisions and overdue work using the database's local date.

```sql
SELECT day, kind, sum(events) AS total
FROM workspace_em.ingest_daily
GROUP BY day, kind ORDER BY day DESC, kind;

SELECT kind, reason, count() AS total
FROM workspace_em.ingest_attention
GROUP BY kind, reason;
```

Run `TEST_CLICKHOUSE=1 node --test tests/ingestion.test.mjs` after initialization. The integration tests create randomly named temporary tables and views and remove them on completion. They do not write to application data.
