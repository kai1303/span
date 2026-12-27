[← Span](../README.md)

# Agents and automations

Choose a local CLI for chat, scheduled reports or sync suggestions. The CLI can send context to an external provider. Check the [security guidance](../SECURITY.md) before sharing material.

[AI agents](#ai-agents) · [AI automations](#ai-automations) · [AI sync](#ai-sync) · [Span Agent](#span-agent) · [Agent results](#agent-results)

## AI agents

Open **Integrations** and find **AI agents** below the connection map. **All** shows every supported agent. **My integrations** shows agents installed on the API machine. Select an agent to view its setup instructions or check its sign-in. **Test connection** sends a short test prompt without Span records. It can use billable quota. **Make default** stores only an agent ID in this browser. Individual selections in the AI sync dialog and the chat composer are independent. Credentials stay under the CLI’s control. Use the CLI to sign in or out, then refresh. A failed request never falls back to another agent.

| Agent ID | Sign-in on the API machine | Model |
| --- | --- | --- |
| `codex` | Run `codex login` with ChatGPT | Account default |
| `claude` | Run `claude auth login` or provide `ANTHROPIC_API_KEY` to the API | Claude Code default |
| `gemini` | Run `gemini` and sign in with Google, or set `GEMINI_API_KEY` for the API | Gemini CLI default |
| `opencode` | Sign in to OpenAI using `opencode auth login` or set `OPENAI_API_KEY` for the API | `openai/gpt-5.4` |

On Apple silicon, npm installs a project-local OpenCode CLI. Run `node_modules/opencode-darwin-arm64/bin/opencode auth login` from the project folder. The API prefers this binary and otherwise uses PATH. Restart the API after changing its environment. The provider you choose can receive private text. Review data access and your provider’s terms before selecting it. `GET /api/v1/workspaces/personal/agents` reports CLI installation and Tools support. It does not run a prompt.

## AI automations

The connection map under **All** and **My integrations** shows each matching workflow from its source apps through its assigned AI agent to the automation and its output. Direct app connections remain visible below those routes. With no saved workflows, dashed template previews show possible paths from connected apps.

Hover or focus a node to trace its connections. Select an app or agent for setup, a workflow to edit it, a running workflow for progress or an output to filter the list. Paused routes are dashed and errors appear in red. Opening the diagram never starts a run.

Find **Automations** below **AI agents** on the personal Integrations page. Start with Morning briefing, Meeting preparation, Engineering blockers, Follow-up detection, Weekly engineering report or a blank automation. Pick an agent, edit the instructions and check the exact accounts and scopes. Templates start paused. **Run now** performs one confirmed run and leaves the schedule unchanged. Turn on **Enable schedule**, review the permissions and confirm to start recurring runs. Each run can consume provider quota. Up to 16 automations can be saved.

- **Briefing only** shows the latest validated findings and source links under **View results**. **Review suggestions** also queues new items in AI sync for manual review. A model cannot publish, create tasks or modify records. Reports reflect the bounded source samples below, so a weekly report may cover only part of a week.
- The local Rust API checks schedules about every 25 seconds, even when the browser is closed. Keep the Mac awake and the API and ClickHouse running. Daily, weekday and weekly times follow the API machine’s local clock. Four-hour intervals begin on save. After downtime, one overdue run may start, then the next future occurrence is scheduled. One AI sync runs at a time.
- The meeting trigger checks the next six eligible imported Calendar events and groups newly due timed events in the 30 minutes before they start. A manual run checks the next six eligible events without the time window. Calendar descriptions require an explicit recurring opt-in. Automated Gmail reads use subject and metadata only. Changing agent clears selected sources and disables the schedule until you reselect and confirm.
- Changed or disconnected sources pause the schedule at its next check. Review the connection, edit the sources and enable again. Failures appear on the automation. Complete failures pause scheduled runs. Removing an automation leaves previous review suggestions, tasks and run history intact. ClickHouse retains earlier versions of the AI sync ledger.

Use `GET` and `POST` on `/api/v1/workspaces/personal/ai-sync/automations`, `PUT` and `DELETE` on `/{id}`, and `POST` on `/{id}/runs`. Writes require the current workspace ETag in `If-Match` and the listing version in `X-Sync-Version`. Test with `cargo test --manifest-path backend/Cargo.toml automation_lifecycle -- --ignored --nocapture` using a local ClickHouse instance. This creates an isolated database and uses synthetic inputs.

## AI sync

Open **Integrations → AI sync** in your personal workspace. Select sources and choose **Run AI sync**. Choose your signed-in agent in **Sources**. Changing agents clears the current selections. The History tab records the agent used for each run. Runs launched in this dialog are manual. Scheduled runs appear in History with the automation name. Connect or resume apps using their existing setup dialogs first. For Slack, enable Mentions. Connected sources appear first. Open **Other sources** to set up another app. Select a row to include it. The Gmail message text option appears directly under Gmail.

| Source | Data sent to the selected agent |
| --- | --- |
| Gmail | Up to six previously synced thread subjects and selected metadata. With **Include Gmail message text** you approve `gmail.readonly` separately for this run. The service checks the connected account, reads up to six recent messages under the selected label and uses one plain text excerpt per thread or a snippet. Attached files are excluded. |
| Slack | Up to six recent mentions with message text and channel context. Turn on Thread links for source links. |
| GitHub | Up to two open and three merged pull requests per selected repository, ordered by recent updates. Merged items are checked for explicit follow-ups. Includes descriptions, review status and comments. Uses the connected GitHub CLI identity. |
| GitLab | Up to six merge requests from the configured project with the selected states, author and optional descriptions. |
| Confluence | Up to six current pages from the selected space with edit dates and optional titles and text excerpts. |
| Jira | Up to six matching active sprint issues, including due dates, description excerpts, status and selected sprint details. |
| Notion | Up to six recently edited shared pages with selected title and date metadata. Page contents stay in Notion. |
| Google Drive | Up to six files from the last import, with selected names and dates. File contents stay in Drive. |
| Google Meet | Up to six rows from the last five meetings, including any selected transcript excerpts and possible action items. |
| Google Calendar | Next six upcoming synced events from selected calendars. Titles and times by default. **Include event details for this run** adds a description excerpt and an indication of video or location availability. Private, confidential, cancelled and declined events and events of unknown visibility are excluded. |
| Grafana | Up to six alerts with selected state and labels. |
| PagerDuty | Up to six entries, including up to two on-call rows when incidents are present. |
| Linear | Up to six recently updated assigned issues with descriptions, state, project, due date and comments. |

Calendar can generate **Preparation** suggestions for interviews, reviews, demos and other meetings that need advance work. Check **Include event details for this run** for agenda-specific suggestions. Span uses the existing Calendar import without extra Google permissions. It omits the guest list, organizer, conference URL and exact location fields. It filters common links, contact information and passcodes from descriptions, but excerpts can still contain sensitive information. The option resets after a run and on retry. If the model returns no finding for a clearly titled interview, Span can suggest a standard interview checklist. The invitation stays linked for review.

The Rust API hosts a private in-process MCP client and server using the [Rust MCP SDK](https://github.com/modelcontextprotocol/rust-sdk). It discovers and calls only the tools selected for one run. No MCP listener or global Codex configuration is needed. Ordinary Agent sessions stay isolated. The service passes selected records to the chosen read-only CLI session. Excerpts are limited to 1,400 characters per record. Credentials and source links are kept out of the model input. Text can itself contain private data. Only select sources you are allowed to share.

Open **Review** to check each suggestion against its sources. **Edit** lets you change the title and description while keeping references. Edits stay in the open dialog until you add the task. Source references are checked against the supplied records. The model can still misunderstand them. **Add task** saves a personal backlog task with source links. **Dismiss** removes a suggestion. Neither action sends anything to a provider. AI sync has no publishing tools. ClickHouse keeps versioned review results, source titles and links, fingerprints and run summaries. The current queue retains ten recent run summaries and 500 deduplication IDs. It does not store a second copy of the raw input. Existing suggestions remain reviewable after disconnect. Open **History** to see recent results. **Retry failed** selects failed apps that are currently connected. Check the current scope and confirm the new run. Gmail text consent resets on every retry.

`GET /api/v1/workspaces/personal/ai-sync` returns available sources, progress, pending suggestions and history. `POST /ai-sync/runs` under the workspace accepts `sources` from that response, `version`, optional `agent` (defaults to `codex`), `gmailText` and optional `calendarDetails` (defaults to false). `DELETE /ai-sync/suggestions/{id}` requires `X-Sync-Version`. Both writes require the workspace ETag. Run `cargo test --manifest-path backend/Cargo.toml ai_sync_lifecycle -- --ignored --nocapture` with local ClickHouse for an isolated MCP and HTTP test.

## Span Agent

Set up an [AI agent](#ai-agents) on the API host. Choose the agent beside the chat controls before sending a message. Open Agent in the bottom right or press Cmd+J or Ctrl+J. Ask a question, for example “Which project does this task belong to?” or “Why is this project off track?” Use Stop to cancel generation. Minimizing keeps the current draft and conversation. Reloading clears the chat history.

The chip identifies the attached page, member tab or open record. The app takes a snapshot when you send, including current detail edits, selected fields, up to 24 relevant records and up to three consecutive recent turns with the same agent and context. Long notes are shortened. Page context covers the underlying collection and its summaries, independent of display filters. With page context off, the model receives no page facts or conversation history. Tools mode can still access the chat files. Check important answers against the linked record.

**Ask** is the default. Questions use your chosen agent with no commands or file access. Files stay in the browser in this mode. Recent and related item shortcuts run locally.

**Tools** is available only with Codex. It enables real shell commands and file edits in the current chat. Attach a UTF-8 text file with + or drag it into the panel, then turn on Tools. Try “Write a release brief for this ticket in brief.md and run wc -w to check its length.” Open the tool calls to see inputs, output and exit status. Review the diff, download a result or use Copy folder path to find the saved changes. Follow-up requests with Tools on get the latest successful chat copies. A new chat starts empty. Stop cancels the running turn. Minimize keeps it running.

Tools sends your question, selected context and text copies to the local API. Codex can send file contents and command results to OpenAI. Use up to 20 text files, each up to 32,000 bytes. Hidden paths, links, special files and binary data are unsupported. There is no network access for commands, connected MCP, elevated access or direct editing of Span records. The API uses an ephemeral folder and validates output independently. It saves added and modified text files in a new folder under `~/Library/Application Support/Workspace-EM/Agent Files/{space}` on macOS. Saved copies remain after reload. Deleting a file in chat removes it from subsequent turns. Your originals and previous exports stay intact.

`POST /api/v1/workspaces/{space}/answers` accepts a question, optional `agent` (defaults to `codex`), optional context and optional history. Including `toolFiles` (an array of relative path and content pairs, empty for a new folder) explicitly selects Tools. Each request uses a fresh CLI process and passes the prompt through standard input. The response is newline-delimited JSON with status, optional commentary, tool updates keyed by id, toolDelta output, final text, optional verified outputs and a final done or error event. Neither mode changes the workspace revision.

## Agent results

Use **Preview response**, **Structured results**, **All 11 charts** or **Preview error** in the [gallery](http://localhost:5186/components.html#corner-popover), then press Send. Gallery previews are synthetic and never invoke Codex. Expand and restore preserve the custom panel size and draft. Minimize to keep a request running. The Agent button shows activity, unread replies and errors. Opening a conversation acknowledges only its own update.

Live answers appear progressively and support Markdown, highlighted code, Mermaid diagrams, diffs and callouts. Ask for a sortable table, a proposed rewrite, or an interactive chart. Charts support bar, line, area, scatter, difference, pie, donut, funnel, treemap, segmented and waffle. Focus or click a mark to inspect a value. Pin with Enter and release with Escape. Copy the data, copy the image or download a PNG.

Model output is untrusted. Closed `agent-component` and `recharts-json` fences accept validated display blocks only. Invalid blocks stay readable as code. The client also accepts ordered Space response snapshots in a `response` event with messages, tool groups, components, file previews, changes and follow-up suggestions. Only trusted transport events can supply tool activity. In Tools mode the adapter emits live command and patch events from the current turn. The gallery always uses synthetic results. Document edits are proposals, file links resolve only within the response and HTML/canvas previews are sandboxed with scripts disabled.

Run `node tests/agent-tools-live.mjs` after building the release API to exercise the signed-in CLI against a disposable database on port 5188. This uses synthetic text, verifies patching and shell writes across turns and checks the read-only path. With all services running, run `node tests/agent-live.mjs` using the built-in synthetic records to inspect answers for each domain and measure headers, first token and completion separately. The 200 ms response target is checked for headers. Model generation can take several seconds.
