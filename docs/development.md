[← Span](../README.md)

# Development

Run commands from the repository root unless a different directory is specified. See [local setup](../README.md#try-it-locally) for prerequisites.

[Architecture and checks](#architecture-and-checks) · [REST API](#rest-api) · [Reusing the components](#reusing-the-components) · [Icons](#icons)

## Theme preference

Span defaults to Dark and stores the browser-local preference under `span.theme.v1`. Open **Profile** at
the bottom of either sidebar and choose Light, Dark, or System under **Appearance → Theme**. System follows
live OS color-scheme changes. Span falls back to Dark when the browser cannot read storage or resolve
the system preference.
The component gallery uses the same preference. Workspace records and API requests exclude it.

Use **Profile → Identity** to save a display name in this browser. Each role and example workspace keeps
its own override. **Cancel** discards edits and **Reset** removes the override. Neither the name nor the
theme changes assignments, the search identity or connected accounts.

After `npm run build`, run `node tests/theme-browser.mjs` to check both roles, persistence and live
system changes in Brave. Run `SPAN_TEST_THEME=light npm run test:brave` for the Light gallery suite.
The regular `npm run test:brave` checks Dark.

## Architecture and checks

See [Contributing](../CONTRIBUTING.md) for local checks, fixture conventions and review guidance.

Read AGENTS.md and each applicable RULES.md before editing. The frontend domains own their workflows and calculations. Shell and editor modules compose these workflows. Shared UI lives in src/design-system and src/controls. Rust separates the HTTP adapter, domain invariants, and ClickHouse storage in backend/src. Writers check the current workspace revision under a per-role writer lock and append one change batch. Reads check ClickHouse before reusing decoded records.

- `npm test` runs the Node test suite without requiring a database. It checks that each gallery component has a Brave test.
- `npm run test:brave` builds an isolated preview on port 5198 and runs the gallery and workspace icon checks in headless Brave. Install Brave locally and set `BRAVE_PATH` if the executable is in a custom location. To run a single check, use `npm run test:brave -- --grep "TimePicker"`. The gallery blocks API requests. Workspace checks use synthetic API responses. Both block external requests.
- With ClickHouse running, `npm run test:integration` builds the Rust release binary and runs the Node suite with the ingestion and restart tests enabled. Keep port 5188 free.
- After building the UI and release API, run `node tests/flow-browser.mjs` with ClickHouse running. It tests transition persistence, example charts, evidence, mobile layout and a simulated AI response in isolated workspaces. Use ports 5188 and 5298 exclusively during the run.
- Run `node tests/benchmark-browser.mjs` with the same prerequisites and ports to check Insights benchmarks in both example workspaces. It covers group selection, prior-period evidence and mobile layouts. Set `CAPTURE` to an existing directory for screenshots.
- After building both the UI and release API, run `node tests/people-intelligence-browser.mjs` with ClickHouse running. It checks the example workflow, AI input boundaries with a simulated agent, chart drill-downs and saved drafts in Brave on ports 5188 and 5299. Set `CAPTURE` to an output folder for screenshots.
- `npm run build` type checks and builds both entry points. `npm run preview` can serve this build on the same port after stopping Vite development mode.
- In `backend/`, run `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings` and `cargo test --locked`. With ClickHouse running, use `cargo test --locked -- --include-ignored --skip live_public_read --test-threads=1` to include local integration tests. Running the timing checks sequentially avoids contention between fixtures.
- `REPORT=latency.csv npm run benchmark` tests 167 REST operations against a temporary database on a separate API port, using 1,000 initial records. The test verifies persistence across restart and fails on a measured duration of 200 ms or more. It exercises one local client sequentially. Set `SPAN_ROLE=ic` to benchmark IC. Stop other benchmark runs before starting. After building both the UI and release API, run `node tests/ic-browser.mjs` to check role isolation and IC setup in Brave.

### Knowledge Graph

Select a node with a click, Enter or Space. **Back to previous node** retraces up to 100 selections in
Ring or Free. Hover only highlights. **Back to ring** or Escape clears the trail, as do search, filter
and view changes.

Run `node tests/knowledge-scale.mjs --windows` for the synthetic 10,000-change comparison. It checks
ordered node and link identity while alternating the full graph and Delivery filter across selections.
`baselineMs` and `indexedMs` report median/p95 milliseconds after one warm-up per ranking, not pass/fail
thresholds. After building, run `node tests/knowledge-map-browser.mjs` for the isolated interaction checks.

## REST API

The base resource is `/api/v1/workspaces/{space}` with `personal` and `example` for EM, or `ic` and `ic-example` for IC. Only `personal` and `ic` expose connections. GET returns the workspace and a quoted revision ETag. Send this value in If-Match on every write and use application/json bodies. Success returns a fresh ETag. Missing preconditions return 428 and stale edits return 412. Errors use application/problem+json. Refetch before resolving conflicts.

Use the collection names in src/domains/resources.ts. For example, GET /tasks supports limit, offset, status, projectId, team and q. POST creates a task and returns 201 with Location. Use GET, PUT, PATCH and DELETE on /tasks/{id}. PUT replaces domain fields and PATCH merges supplied fields. DELETE returns 204. POST /imports takes items and descriptions and validates the batch before writing.

GET /task-transitions returns a map of reportable task IDs to ordered pairs of Unix milliseconds and status. The first entry is the first recorded observation. Later entries are status changes. A deletion ends the lifetime. The response excludes record bodies and uses the workspace revision as its ETag.

GET /{collection}/{id}/activity returns up to 100 recent field changes in chronological order. Each event includes a revision, a millisecond timestamp, the changed field names and a creation flag. The endpoint excludes comments, automatic timestamps and metric history. Comments belong to the record and the detail view combines them with these events. The short code in the header abbreviates the identifier. Copy ID returns the complete value.

## Reusing the components

The [views and filters](http://localhost:5186/components.html#views), [writing](http://localhost:5186/components.html#writing) and [project tracking](http://localhost:5186/components.html#tracking) examples in `src/WorkspaceExamples.tsx` use the public exports from `src/design-system`. Reload the gallery to reset the examples.

- Use `useView` with domain field definitions to combine filter rules, chips, grouping, display options and a breakdown. Render the filtered rows and apply the same rules to tab counts with `match`.
- `RichTextEditor` loads Tiptap on demand and reads and writes Markdown. Type `/` for blocks or `@` for a record link. Select text for formatting. Templates append to existing notes. In a saved record outside a dialog, Command-click or Ctrl-click an internal mention to follow it.
- `ProjectComposer` is the shared New project dialog for [Projects](http://localhost:5186/?example#/projects), the command menu and [Overlays](http://localhost:5186/components.html#overlays). Use the menu by the icon for Objective and Lead assessment. The gallery keeps its examples and generated outline local. The app only sends a request to the Span agent when you press Send. Review the response before appending it to the description.
- The project, its milestone tasks and upstream dependencies are validated together. A single project uses the project endpoint. A project with linked rows uses one revision-checked batch so a failed save cannot leave partial records. Unsaved edits trigger a discard prompt when closing the dialog.
- Project milestones are project tasks labeled `Milestone`. The tracker counts their linked child tasks. New project updates capture the completed and total task counts. The graph uses the latest captured counts per past day and live counts for today. Older updates without counts remain in the feed.

The [inline editing gallery](http://localhost:5186/components.html#inline-editing) demonstrates `InlineText`, `Peek` and `IssueActivity`. See [`ActivityFeed`](http://localhost:5186/components.html#activity) for a feed of updates. These components take data and callbacks from their parent. The gallery uses temporary, in-memory examples.

Import `NextUpCalendar`, `Calendar` and `Metrics` from `src/design-system` inside the shared `.dm` theme from `src/components.css`. See `src/Library.tsx` for a working example.

- NextUpCalendar displays a local 09:00–17:00 workday using a supplied clock, meetings and focus tasks. Its parent handles view changes, focus reservation and meeting moves. The sample clock is fixed at 09:40. The gallery permits one focus reservation at a time and clears changes on reset or reload.
- Calendar takes a controlled local YYYY-MM-DD value, an onChange handler and optional events. Event times use 24-hour HH:mm. Supply onEvent to open details. The arrow keys move between dates, Home and End move within the week, and Page Up and Page Down change months.
- Metrics takes an items array. Each item has an id, label and value. Set previous for comparisons, history for a sparkline, and lowerIsBetter for measures such as cycle time. The gallery calculates 7-day and 30-day examples against the preceding period.

## Icons

Open the [icon gallery](http://localhost:5186/components.html#component-TwoToneIcon) to compare symbols at 16, 18 and 24 px. Choose the icon by what the user needs to recognize.

| Context | What to use |
| --- | --- |
| Sidebar, page header and Go to commands | Look up the destination in [`navigationGlyphs`](../src/shell/navigationGlyphs.ts). Decisions uses a signpost and Commitments uses a handshake. |
| Record with known state | Render [`<Glyph item={item} />`](../src/controls/Status.tsx). This preserves task stages and custom project artwork. |
| Record type or property | Use [`recordGlyphs` or `workspaceGlyphs`](../src/design-system/workspaceGlyphs.ts) with `TwoToneIcon`. The checked square means My tasks. The clipboard means a generic task. The internal kind `issue` appears as “Task” in Span. |
| Automations and empty states | Use neutral two-tone symbols. Keep provider logos and avatars intact. A clear text-only state can stay text-only. |
| Actions and status | Use light outlines for actions such as Edit and Close. Pair status color with a distinct shape and an accessible label. Keep meaningful alert and severity cues. |

In a list of one record type, omit repeated decoration when the heading already identifies every row. In mixed results, show the record type or workflow state. A planned task uses an open circle. Only a completed task gets a checked circle.

Reuse the existing mapping before adding artwork. [`TwoToneIcon`](../src/design-system/TwoToneIcon.tsx) combines a filled Phosphor icon with an accent path on the same 256-unit grid. Both layers inherit the foreground. Use `size={16}` for a compact row, the 18 px default for navigation or `size="auto"` when the parent sets the dimensions.

Leave the icon unlabeled beside equivalent text. Name an icon-only button on the button itself. Pass a `label` to the icon when it conveys additional information such as a blocked state.

Run `node --test tests/navigation-icons.test.mjs` to verify the mappings. Run `npm run test:brave -- --grep "TwoToneIcon|Workspace icons"` to check rendered artwork, task status names and the monochrome template icons. When adding a destination, check its sidebar link, header and command together.
