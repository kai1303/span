[← Span](../README.md)

# Agents and automations

Choose a local CLI for chat, scheduled reports or sync suggestions. The CLI can send context to an external provider. Check the [security guidance](../SECURITY.md) before sharing material.

[AI agents](#ai-agents) · [AI automations](#ai-automations) · [AI sync](#ai-sync) · [Knowledge extraction](#knowledge-extraction) · [Span Agent](#span-agent) · [Span MCP](#span-mcp) · [Agent results](#agent-results)

## AI agents

Open **Integrations** and find **AI agents** below the connection map. **All** shows every supported agent. **My integrations** and the chat picker show installed agents with local sign-in credentials for the provider Span uses. If the saved default is unavailable, chat shows the first connected agent without changing the saved preference. Select an agent to view its setup instructions or check its sign-in. **Test connection** sends a short test prompt without Span records. It can use billable quota. **Make default** stores only an agent ID in this browser. Individual selections in the AI sync dialog and the chat composer are independent. The API checks local credentials without returning them to the browser. Only a connection test confirms the provider can answer. Use the CLI to sign in or out, then refresh. A failed request never falls back to another agent.

Choose a model beside the agent in the chat composer. Span remembers each choice per agent and workspace in this browser. **Default** restores the behavior below. Changing the chat model leaves automations and sync alone. If a saved model is unavailable, choose another model or Default before sending.

Codex lists visible account models. OpenCode lists OpenAI chat models from its CLI catalog. Claude Code and Gemini CLI offer their built-in model aliases. Your provider determines model access and pricing. Model discovery runs without sending a prompt. `GET /api/v1/workspaces/{space}/agents/{agent}/models` returns 202 while discovery runs, then a list of IDs, labels and default flags. The optional `model` on an answer request selects an ID for that agent.

| Agent ID | Sign-in on the API machine | Default model |
| --- | --- | --- |
| `codex` | Run `codex login` with ChatGPT | Account default |
| `claude` | Run `claude auth login` or provide `ANTHROPIC_API_KEY` to the API | Claude Code default |
| `gemini` | Run `gemini` and sign in with Google, or set `GEMINI_API_KEY` for the API | Gemini CLI default |
| `opencode` | Sign in to OpenAI using `opencode auth login` or set `OPENAI_API_KEY` for the API | `openai/gpt-5.4` |

On Apple silicon, npm installs a project-local OpenCode CLI. Run `node_modules/opencode-darwin-arm64/bin/opencode auth login` from the project folder. The API prefers this binary and otherwise uses PATH. Restart the API after changing its environment. The provider you choose can receive private text. Review data access and your provider’s terms before selecting it. `GET /api/v1/workspaces/personal/agents` reports CLI installation, local connection status and Tools support. Codex and Claude report sign-in through their CLI status commands. Span shares results for 15 seconds and returns `checking: true` while a command runs. Gemini and OpenCode use provider-specific local credentials. No prompt runs during discovery.

## Agent Studio and Workflow Builder

Open **Extensions → Browse extensions** to add [Agent Studio](http://127.0.0.1:5186/?role=em#/agent-studio) and [Workflow Builder](http://127.0.0.1:5186/?role=em#/workflow-builder) to the sidebar. Both are available separately in IC and EM. [Try the example](http://127.0.0.1:5186/?role=ic&example#/agent-studio) to edit synthetic profiles and paused workflows until reload. The example skips provider calls.

In Agent Studio, choose **New agent** or customize a starter. **Save profile** stores the name, provider, instructions, Knowledge excerpt and Memory notes for that agent. Clear an excerpt or notes and save again to remove them. Renaming an agent keeps its data. Workflows only receive the provider and instructions.

In a personal workspace, **Preview request** shows the instructions, sample, notes and reference text that **Test agent** sends to the selected provider. Tests can consume quota. You can enable **Span MCP** for one Codex test to search public workspace records. File tools stay off. Automation runs additionally enforce AI sync's structured output and evidence rules.

**Run history** keeps the last 10 playground requests and results for each agent, including failed and stopped tests. Existing agents save runs automatically, including any draft text sent for that test. New agents keep their runs when you first save the profile. Saved replies are limited to 32,000 characters. **Reuse input** restores just the sample. **Clear history** immediately clears a saved agent's history. Clearing notes or an excerpt alone leaves previous requests intact. Span uses an append-only ClickHouse log, so clearing data removes it from the current view and does not erase previous storage revisions.

**Use in workflow** starts a paused draft. Select connected sources and choose a schedule and output. Applying a profile copies its instructions and provider and clears the draft's source permissions. Later profile changes or deletion leave saved workflows intact. In Workflow Builder, select a workflow on the map or open it from the list. Select a node inside the editor to jump to its settings. Integrations and Workflow Builder share the same workflows, permissions, schedules and history.

An optional **Second pass** checks the first agent’s findings. Choose **Any findings**, **Risk found** or **No findings**. A match runs the selected profile. **Otherwise** keeps the first result or runs a different profile. Only one second agent can run. It receives the same approved source sample and replaces the first result. A failed pass stops the workflow. Changing either agent clears the source selection. Review the sources before enabling the schedule. **View results** and **AI sync → History** show which second profile ran.

Enable **Approve before running** to hold each scheduled run for review. Open **Review run** to inspect the agents, instructions, output and sources. **Approve and run** processes current data once. **Skip** advances the schedule without an agent call. The workflow holds one request at a time, even after a restart. While waiting, it does not accumulate missed runs. Editing or pausing the workflow cancels that request. Meeting triggers check Calendar before asking for approval and process only meetings from that request that still qualify.

Under the automation resource, a waiting rule has an `approval` with an ID and request time. Send `POST /{id}/approvals/{approvalId}` to approve or `DELETE` at the same path to skip. Both require the workspace and sync revisions. Each ID applies to one occurrence. A pending approval blocks manual runs.

The automation listing includes up to 32 profile templates per workspace. Under the same automation resource, `GET /profiles/{id}` returns that profile, its private studio data and the sync version. Use `POST /profiles`, `PUT /profiles/{id}` or `DELETE /profiles/{id}` with the same revision and sync preconditions as workflow writes. Send `{profile, studio}` to save both together. A template-only update preserves the existing studio data.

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

Open **Integrations → AI sync** in your personal workspace. Select sources and choose **Run AI sync**. Choose your signed-in agent in **Sources**. Changing agents clears the current selections. The History tab records the agent used for each run. Runs launched from Sources are manual. Scheduled runs appear in History with the automation name. Connect or resume apps using their existing setup dialogs first. For Slack, enable Mentions. Connected sources appear first. Open **Other sources** to set up another app. Select a row to include it. The Gmail message text option appears directly under Gmail.

| Source | Data sent to the selected agent |
| --- | --- |
| Gmail | Up to six previously synced thread subjects and selected metadata. With **Include Gmail message text** you approve `gmail.readonly` separately for this run. The service checks the connected account, reads up to six recent messages under the selected label and uses one plain text excerpt per thread or a snippet. Attached files are excluded. |
| Slack | Up to six recent mentions with message text and channel context. Turn on Thread links for source links. |
| GitHub | Up to two open and three merged pull requests per selected repository, ordered by recent updates. Merged items are checked for explicit follow-ups. Includes descriptions, review status and comments. Uses the connected GitHub CLI identity. |
| GitLab | Up to six merge requests from the configured project with the selected states, author and optional descriptions. |
| Confluence | Up to six current pages from the selected space with edit dates and optional titles and text excerpts. |
| Jira | Up to six matching active sprint issues, including due dates, description excerpts, status and selected sprint details. |
| Notion | Up to six recently edited shared pages with selected title and date metadata. General AI sync never reads Notion page text, even when imported for Knowledge. |
| Google Drive | Up to six files from the last import, with selected names and dates. File contents stay in Drive. |
| Google Meet | Up to six rows from the last five meetings, including any selected transcript excerpts and possible action items. |
| Google Calendar | Next six upcoming synced events from selected calendars. Titles and times by default. **Include event details for this run** adds a description excerpt and an indication of video or location availability. Private, confidential, cancelled and declined events and events of unknown visibility are excluded. |
| Grafana | Up to six alerts with selected state and labels. |
| PagerDuty | Up to six entries, including up to two on-call rows when incidents are present. |
| Asana, ClickUp and Todoist | Up to six task titles and selected metadata per app from the last sync. A failed refresh blocks AI use until the next successful sync. Descriptions and comments are excluded. |
| Linear | Up to six recently updated assigned issues with descriptions, state, project, due date and comments. |

Calendar can generate **Preparation** suggestions for interviews, reviews, demos and other meetings that need advance work. Check **Include event details for this run** for agenda-specific suggestions. Span uses the existing Calendar import without extra Google permissions. It omits the guest list, organizer, conference URL and exact location fields. It filters common links, contact information and passcodes from descriptions, but excerpts can still contain sensitive information. The option resets after a run and on retry. If the model returns no finding for a clearly titled interview, Span can suggest a standard interview checklist. The invitation stays linked for review.

The Rust API hosts a private in-process MCP client and server using the [Rust MCP SDK](https://github.com/modelcontextprotocol/rust-sdk). It discovers and calls only the tools selected for one run. No MCP listener or global Codex configuration is needed. Ordinary Agent sessions stay isolated. The service passes selected records to the chosen read-only CLI session. Excerpts are limited to 1,400 characters per record. Credentials and source links are kept out of the model input. Text can itself contain private data. Only select sources you are allowed to share.

Open **Review** to check each suggestion against its sources. **Edit** lets you change the title and description while keeping references. Edits stay in the open dialog until you add the task. Source references are checked against the supplied records. The model can still misunderstand them. **Add task** saves a personal backlog task with source links. **Dismiss** removes a suggestion. Neither action sends anything to a provider. AI sync has no publishing tools. ClickHouse keeps versioned review results, source titles and links, fingerprints and run summaries. The current queue retains ten recent run summaries and 500 deduplication IDs. It does not store a second copy of the raw input. Existing suggestions remain reviewable after disconnect. Open **History** to see recent results. **Retry failed** selects failed apps that are currently connected. Check the current scope and confirm the new run. Gmail text consent resets on every retry.

`GET /api/v1/workspaces/personal/ai-sync` returns available sources, progress, pending suggestions and history. `POST /ai-sync/runs` under the workspace accepts `sources` from that response, `version`, optional `agent` (defaults to `codex`), `gmailText` and optional `calendarDetails` (defaults to false). `DELETE /ai-sync/suggestions/{id}` requires `X-Sync-Version`. Both writes require the workspace ETag. Run `cargo test --manifest-path backend/Cargo.toml ai_sync_lifecycle -- --ignored --nocapture` with local ClickHouse for an isolated MCP and HTTP test.

## Knowledge extraction

Open **Knowledge → Review → Choose sources** in the personal workspace. Choose an installed agent and the sources you can share. Extraction is off until you start it. The agent may send excerpts to its provider and each run can consume quota.

- **Slack channels and threads** uses [personal Slack history](integrations.md#personal-slack-history). Select the channels or threads in Integrations first, then explicitly select this source here. A schedule waiting for mentions cannot enroll channel history. When history is enabled, Knowledge only sees the selected conversations.
- **Slack mentions** is available when channel history is off. Enable Mentions in Slack setup to read up to 40 recent mentions. Thread links are optional.
- **Google Meet transcripts** uses available transcript text from up to five synced meetings. Enable transcripts in Google Meet setup. Action items alone do not qualify.
- **Notion pages** and **Confluence Cloud pages** use [synced page evidence](integrations.md#page-evidence-for-knowledge), up to six recently edited shared Notion pages or six current pages from your selected Confluence space. Enable **Page text** and **Page links** in each integration first. Only nonempty text with a safe provider page link qualifies. Select each source here explicitly: neither waiting for a connection nor selecting all Span documents includes these imports.
- **Span documents** reads the saved text of up to 20 individually selected documents or all eligible documents, including future ones, when explicitly selected. Private records and their descendants are excluded.

With a schedule, you can select Slack mentions and Meet before connecting them. Span starts reading each source on the next scheduled run after it becomes available. It binds the selected account and settings at that point. A subsequent change of account or settings requires a new selection. An empty workspace can wait for documents without making model calls.

On first setup, **Automatically accept corroborated links** and **Repeat every 4 hours** start checked. Choose **Extract and schedule** to begin. While catching up, automation checks for the next batch after a minute. Turn off the repeat setting for **Extract now**. In **Ontology**, choose **Enable automation** to resume with an existing selection. Keep the local API and ClickHouse running or install [background checks on macOS](#background-checks-on-macos). **Pause schedule** stops future extraction runs. Extraction errors pause the schedule. Running again replaces the source selection and schedule. Changing agents clears the draft selection.

The EM workspace uses twelve graph domains. Knowledge arranges populated sectors clockwise in the order below. The example workspace connects the capture worker to its queue, cache, container, pod and network. You can also follow the service to its availability objective and error budget.

| EM domain | Entity types |
| --- | --- |
| Strategy | Objective, Initiative, Budget, Metric |
| Product | Requirement, Feature, User story, Acceptance criterion |
| Delivery | Project, Task, Document, Link, Risk or dependency, Commitment, Decision |
| Architecture | Service, Component, API, Database, Microservice, Queue, Cache, Data flow, External dependency |
| Code | Repository, Pull request, Commit, Branch, Code review, Code change |
| QA | Test suite, Test case, Test run, Defect, Regression |
| CI/CD | Pipeline, Build, Artifact, Release, Feature flag, Deployment |
| Infrastructure | Environment, Cluster, Namespace, Workload, Route, Cloud resource, Application, Pod, Node, Container, VPC, Load balancer, DNS |
| Operations | Incident, Alert, Runbook, Symptom, Resolution, SLO, SLA, Error budget, Root cause, Postmortem, On-call rotation |
| People | Team member, Stakeholder, Position, Candidate, Growth note, Delegation, Team check-in, Team, Department, Role, Responsibility |
| Communication | Meeting, Conversation, Channel, Message, Transcript |
| Knowledge | Report, Topic, Concept, Question, Definition |

**Knowledge → Ontology** lists 86 built-in EM entity types and 114 relationships, plus observed types such as Factory sessions and certified additions. Choose an example to inspect it in Explorer, then choose **Show on graph**. Approved messages and concepts have their own positions. Their supporting quotes remain available in details.

All 23 workspace record kinds have a sector and branch. Knowledge shows private records with numbered labels such as **Private candidate · 1**. Search these labels by type in Graph or Explorer. Choose **Open record** to see the original. Numbering can change when records are added or removed. Only the local Knowledge view adds these nodes and their saved links. Hiring contributes only IDs for candidates, positions and linked team members, and only in the EM workspace. Private nodes stay out of Home, the search service and the agent graph.

Selected Slack messages, Meet transcripts, imported pages and Span documents can supply explicit assertions such as “Capture worker publishes to Capture events” or “Ledger review identifies disk exhaustion”. Named resources come from the source text. An alert alone cannot establish a root cause. The EM agent also retrieves [live infrastructure relationships](operations.md#automatic-discovery-in-the-em-graph) from the selected scope. Graph steps identify the provider. Temporary observations expire independently of approved text evidence.

The IC workspace keeps its original order, 69 built-in entity types and 82 relationships. Services and deployments remain in Operations, meetings in People, environments in Architecture and operational resources in Infrastructure.

Existing EM schedules revisit selected excerpts once after this vocabulary upgrade. Review decisions stay in place. Use full repository references and commit hashes in source material. Unqualified pull request numbers, short commit IDs and generic branch names such as `main` require review even if repeated by different apps.

### Follow a requirement to production

In the example workspace, search Knowledge for **Trace payment captures**, right-click the requirement and choose **Ask agent**. Try “Did Trace payment captures ship to production? Which tests ran?” The example includes simulated build, test and release evidence. In a personal workspace those facts need explicit evidence from selected Slack messages, meeting transcripts or Span documents. The optional IC GitHub check details appear in task and PR views. They do not create build or test assertions in the graph.

With GitHub Flow enabled for Insights, the IC and EM Knowledge graphs also use selected repositories’ pull requests that match a task label such as `acme/shop#47`, a known pull request in approved evidence, or a successful deployment. Span checks the service repository, revision and merge time. An abbreviated SHA must contain at least seven hexadecimal characters and match a single merge in that repository. Failed, future, canceled and rolled-back deployment records do not create automatic rollout links. Review activity alone does not count as approval. Disabling Flow removes the derived links on refresh. Approved quotes remain subject to the normal source and review rules.

Lifecycle questions can follow up to 24 connected links within the agent context budget. Shared repositories, environments, branches, pipelines and test definitions cannot connect unrelated changes through a lifecycle lookup. Use **Trace** for a specific path. An environment target or a recorded merge alone cannot establish production delivery.

Each run checks up to 12 excerpts of up to 1,400 characters. New and changed sources take priority. Longer texts continue across overlapping excerpts and runs. Automatic extraction uses available batch capacity to revisit earlier excerpts for [knowledge gaps](#automatic-enrichment-and-confidence). The agent can propose up to 24 links per run. Span checks the quoted text, both endpoints and the direction of each built-in relationship. Unfamiliar relationships go to **Ontology → Discovery**.

For example, if a Slack mention and a Meet transcript both say “Platform Team maintains Billing Repo”, Span can accept the link automatically. Two messages from Slack alone leave it in **Review**. If a source changes and only one app still supports the link, Span withdraws the automatic approval. Check the original wording before choosing **Approve link** or **Dismiss**. Accepted claims can also link to the source message or transcript and, when available, the Slack thread and channel. Sharing a source alone does not establish a relationship between two entities.

Manual and scheduled page extraction read the selected ClickHouse snapshots through the same local read-only MCP tools. Span checks the provider, account, settings, scope and page revision again after extraction. A change of connection or settings requires re-selection. Check the provider, page title (or placeholder if disabled), link and exact quote in Review. Only current approved links appear in the graph and Explorer. Dismissing a finding suppresses it for that revision. Editing or removing a page, disabling text or links, a sync error, pausing or disconnecting the source withdraws its evidence on the next freshness check.

For example, “Payment migration depends on Ledger” can connect two uniquely titled records. Approval binds matching record IDs once. Ambiguous or missing matches leave quoted evidence only. Saved owners and objectives take precedence. No workspace record is edited. Use **View approved → Remove link** to withdraw evidence. Changes to saved documents, removal from an import or loss of source access exclude stale evidence on the next read. The current review list holds up to 300 proposals and approvals. Earlier versions of the sync ledger, including short quotes and references, remain in ClickHouse.

### Automatic enrichment and confidence

Open **Knowledge → Quality → Knowledge gaps**. The list covers missing owners on active projects, services and commitments, missing maintainers on APIs, components, repositories and databases, unlinked project and service dependencies, projects without a recorded decision, and decisions without rationale, a linked source or decision evidence. A missing link is a question to investigate. A service may genuinely have no dependencies. **Single source app** identifies claims with support from only one app, even when that app contains several matching excerpts.

With **Automatically accept corroborated links** and **Repeat every 4 hours** enabled, Span checks these gaps during scheduled extraction. **Check now** runs the same selection immediately and restarts the four-hour interval. The existing personal source selection and account bindings still apply. Span searches the selected document text and selected Slack messages and Google Meet transcripts locally. It looks for the subject of a gap, or both endpoints of a single-app claim in another app. The agent receives matching excerpts with category hints. It must return exact quotes. Unresolved names and unsupported links stay in review, and dismissals persist for that source revision.

Span tracks hashes of checked questions and windows in the knowledge ledger, up to 64 per revision. During targeted rechecks it selects at most one matching window per source revision in a run. It skips unchanged questions it has checked and makes no model call when there are no inputs. This uses the same agent and quota as extraction. **Pause schedule** stops scheduled enrichment.

Expand a claim in **Review** or open its evidence in **Explorer** for a confidence breakdown. The score measures evidence on a 100-point scale. It cannot authorize an action or override the separate two-app rule.

| Evidence | Points |
| --- | --- |
| Different apps supporting the same resolved fact and time interval | 35 for one, 65 for two, 75 for three |
| Time since Span first observed this quote | 10 under 30 days, 5 from 30 to 89 days, 0 after that |
| A source link retained after validation | 10 |
| Human approval of this quote | 5 |

Conflicting assignments and aliases score zero. The score reflects the evidence available on each read, including changes in source access. A high score on a historical statement does not make it current. First observation measures when Span found an excerpt, which can differ from when it was written. Chat receives a score and app count with approved citations. A score alone never changes a workspace record.

### Names and effective dates

Span groups capitalization and whitespace variants within one entity type. For teams, departments, repositories, services, components, APIs, databases and environments, it also recognizes spaces, hyphens and underscores as separators. A saved record still needs a unique match for automatic approval.

For distinct names, the agent looks for an explicit statement such as “Billing API is also known as PayEdge”. Two apps must agree or you can approve the alias in **Review**. Aliases work for teams, departments, roles, repositories, components, APIs, databases, environments, topics and concepts. Search either name in **Explorer**. The detail view shows the primary name, aliases and original quotes. Competing aliases stay separate. Dismiss incorrect evidence in **Review**. Removing the alias support separates the names and rechecks the relationships that relied on it.

**Review → Timeline** appears when there is dated, approved evidence. It shows past, current and scheduled links. Span reads explicit calendar dates like “From 2026-05-01, Platform Team is part of Engineering” and “Billing API runs in Staging until 2026-06-01”. The start day counts. “Until” and “to” exclude the end day and “through” includes it. First observed is the date Span found the evidence. An undated statement has no inferred start date.

A later confirmed start closes an earlier ownership, objective or parent department assignment. Competing assignments with the same start or overlapping periods without clear start dates need review. Other relationships can coexist. The graph checks validity against the API host’s local calendar on each read. Scheduled runs check changed sources and promote newly corroborated evidence. The timeline only includes evidence from accessible, current source revisions. Removing a source can undo a replacement and restore the earlier link.

Ask the attached agent “Which department was Platform Team in as of 2025-06-01?” to include historical evidence. Current graph paths exclude past and scheduled links. History is limited to dated evidence and does not reconstruct a previous workspace snapshot.

**Trace links** shows accepted evidence on the current record and labels automatically accepted facts. An attached chat can include up to five relevant quotes within its existing context limit. Examples and detached questions skip personal knowledge.

Under `/api/v1/workspaces/personal/ai-sync/knowledge`, use `GET` for current approved links, `GET /timeline` for all approved time periods without conflicts, `POST /runs` to start extraction, `PATCH /claims/{id}` to review a link and `DELETE /schedule` to pause. Writes require the workspace ETag in `If-Match` and the AI sync version in `X-Sync-Version`. For isolated ClickHouse verification, run `cargo test --manifest-path backend/Cargo.toml knowledge_lifecycle -- --ignored --nocapture`. After `npm run build`, run `cargo test --manifest-path backend/Cargo.toml knowledge_browser -- --ignored --nocapture` for the Brave review flow with synthetic sources and agent responses.

### Daily briefing

In a personal workspace, open **Home → Daily briefing → Sources** to see which inputs are selected, which connections are waiting and when extraction is scheduled. This section starts expanded in an empty workspace. **Connect apps** opens Integrations, and **Knowledge** opens the graph where you can review source settings. **Learning** opens the expanded decision and forecast summary in Action history.

Open **Home → Daily briefing** in either role. When there are findings, the bell and **Inbox** share one silent notification per local day. Open it in Inbox to inspect evidence or ask the agent. Opening it from the bell goes to Home. Reading, snoozing and dismissing work independently of each record’s alerts. New findings update the same notification. A dismissal lasts for the day and a snooze can continue into the next day. Span keeps a single notification receipt without storing briefing text or quotes. On manager Home, up to four priorities combine risks with their linked commitments. Their order accounts for severity, timing, ownership gaps, impact and verified follow-ups. In Inbox and contributor Home the first row in each category is a highlight. Choose **Show all** for the full list. Expand a row to open the records and read source quotes. **Ask about daily briefing** prepares a question for the attached agent. When you send it, Span fetches fresh evidence and includes category totals and up to four highlights in the current chat context.

- **Risk** includes open risks, off-track projects, missed project targets, approved blockers and dependencies on struggling projects. An upstream risk is a reason to check impact.
- **Ownership** shows the latest saved change per active record in the last seven local calendar days, including today. Approved assignments can also show a transfer when the previous assignment ends on the new start date. Creating a record with an owner does not count as a transfer.
- **Decision conflict** shows explicit conflicts and flags possible contradictions for review. The comparison looks for opposite actions on the same target, such as “Enable guest checkout” and “Disable guest checkout”, in completed decisions within a project or approved decisions by one actor. Superseded decisions drop out. The comparison uses a limited set of English verbs.
- **Commitment** includes open commitments due today or within the next seven days and overdue saved commitments. For a promise without a saved deadline, Span requires one clear ISO date in the approved quote, such as “by 2026-12-30”.

The in-app briefing rolls over at local midnight and recalculates when workspace records change. Span refreshes approved knowledge and ownership history on workspace load, when entering Home or Inbox from another area, when the tab becomes visible and every 15 minutes while visible. It uses the existing extraction schedule and makes no separate model call or outbound delivery. The **Morning briefing** automation has its own schedule and permissions. Example workspaces never load personal evidence.

The read-only `GET /api/v1/workspaces/{space}/ownership-changes` resource returns the latest ownership change for each eligible record in its current lifetime, with record and owner IDs and a timestamp in milliseconds. The briefing filters these results by local day. Run `node tests/briefing-rest.mjs` after building the release API to exercise the endpoint against an isolated ClickHouse workspace.

### Delivery forecasts

On **Home → Daily briefing**, expand a project risk to compare its target with the projected finish. Ask the attached Home agent “Which projects are slipping?” for up to three warnings. Span uses visible tasks linked by project ID and actual completion times. Approved graph dependencies show which downstream projects and commitments fall due before the estimated finish. An existing project health warning and its forecast share a row.

Span checks active projects due tomorrow through 28 days from today. It requires at least four completions across three distinct days in the last 14 full local days, with activity in both weeks for a date estimate. A recorded project start must cover that window. Open scope excludes undated backlog tasks and tasks scheduled beyond the target. The estimate assumes similar task sizes and stable scope. It counts calendar days, including today and the deadline. Four tasks finished in 14 days and four still open imply another 14 days. With seven days available, about two tasks may remain at the deadline. Span omits exact finish dates beyond 90 days.

If the earlier week meets the sample threshold and no task has finished since, Span flags a stall for projects due within 14 days with at least two tasks left. It gives no projected date. Sparse history can also leave a project without a forecast. An absent warning alone cannot establish delivery.

The background check reports a `forecasts` count and shares the daily reminder key with the same project's impact and follow-up. **Review action** previews a 15-minute calendar review. Approval reserves that time in Span. Scope and deadlines remain unchanged. **Action history** shows the outcome and supports undo.

### Continuous learning

Open **Home → Daily briefing → Action history → Learning** to see how past decisions and delivery results affect suggestions. Each personal workspace learns separately. Examples stay isolated. The learning rules run locally without retraining a model. Changes still require approval.

In **Review action**, choose **Reject suggestion** to demote that action for this finding. Cancel and Escape give no feedback. Undo removes the decision from ranking. Span uses the latest active choice per finding and action type and considers up to 120 distinct choices. After three similar decisions in a category, approvals increase that action’s rank and rejections decrease it. A verified resolution or a finding needing follow-up carries twice the weight of a decision. Reopening a finding removes its earlier success. These checks show what happened after the action and cannot prove causation. Only eligible alternatives can move up. A single remaining choice stays available for manual review.

Every 15 minutes the background job checks outcomes and compares original delivery estimates with actual completion dates, even with Span closed. It saves opaque project and scope references, dates and errors in local ClickHouse. Only aggregate calibration reaches the briefing. A project needs a measured forecast of 4 to 90 days, a deadline in the next 28 days and recorded completion of the project and its scoped tasks. Changes to the project dates or task set replace the baseline. Missing, canceled or reopened projects lose their previous result.

Span evaluates up to 60 completed projects from the last 180 days. After at least five qualify, it tries half the median timing error from the earlier 60%, rounded to whole days and capped at three days in either direction. It applies this correction to the briefing and what-if simulations only when it lowers average absolute error on the later projects. Sparse or stale evidence leaves the original estimate unchanged.

**Forecast accuracy** compares the first estimate the background job saved for each stable scope with the recorded completion date. It shows the average absolute miss in calendar days, the number within two days and the number inside their original ranges. Older observations without a saved prediction stay out of these measures. The historical correction check above evaluates a candidate adjustment separately.

With ten scored forecasts, **Daily briefing** and **What if** show a historical range around each eligible estimate. Span uses the smallest whole number of days that covers at least 80% of previous absolute errors on either side of the estimate. A future delivery can fall outside this range. Dates stay within the 90-day forecast window. Simulations hold upstream handoff estimates fixed and omit ranges for unknown dependency chains. If the range changes during approval, reopen the simulation to review it again.

Choose **Why this action?** under a suggestion to see which evidence supports it. In the briefing you can compare alternatives, see which decisions and outcomes influenced their order and distinguish a default tie from a previous rejection. An explanation never grants permission to act.

### What-if simulation

On manager Home, select a label or ribbon in **Impact map** to see linked records. Select a record to preview it or inspect the finding to review its proposed action. **Changes** compares currently visible records and approved evidence with your previous Home visit in this browser. Your first visit sets a baseline. Span stores comparison signatures separately per workspace and compares up to 1,000 records and 1,000 claims. Records that have disappeared are omitted.

In **Home → Daily briefing → What if**, choose an active project. Try a deadline, defer tasks, plan undated backlog tasks or add and cancel project dependencies. Combine up to 25 changes. The preview compares the saved and proposed plans and highlights downstream projects and commitments. No scenario is saved while editing. A deadline can change which tasks count toward scope. Those tasks keep their own dates unless you explicitly defer them.

The simulation uses the same 14-day sample as delivery forecasts, including for projects outside the automatic alert window. Work can proceed in parallel. A dependency allows a same-day handoff on the later of the upstream target and estimated finish. For example, moving a deadline out a week can remove a projected slip while delaying the handoff to another project. With sparse history, a known dependency can still indicate a minimum delay. Missing estimates remain unknown. Circular paths and chains deeper than 100 records block a simulation. Only current approved graph links with saved endpoints participate. Those links remain read-only.

Ask the agent with Home or Daily briefing attached. Use one explicit change and the full record titles, for example “What if we extend Payment migration by a week?”, “What if we defer Review API proposal from Payment migration?” or “What if Payment migration depends on Platform reliability?” Chat can explain the estimate. Use **What if** to combine changes and approve them.

**Review changes → Approve & apply** saves one workspace revision. Deferred tasks return to Backlog and lose their start and due dates. Planning a backlog task sets it to Planned. Adding a dependency creates a Medium dependency risk. Canceling one retains the original record as Canceled. The server rechecks the day, workspace revision, approved dependencies and edits. **Action history → Undo** reverses the set if the records remain unchanged. Run `node tests/scenario-rest.mjs` and `node tests/scenario-browser.mjs` sequentially against a built release API and frontend to check approval and undo with disposable data.

### Impact and root cause analysis

On a service or incident, attach page context and choose **Investigate infrastructure** without files. Span handles this shortcut locally. It shows the dependency chain, observations, potentially affected services, owners and matching recovery guidance. The shortcut makes no external model call. Other agent prompts use the usual attached context rules. The agent also shows affected routes, source-specific checks and mapped AWS health. See [Infrastructure investigation](operations.md#investigate-with-logs-traces-routing-and-aws) for source setup and limits.

Expand a risk or commitment in **Daily briefing**. Span traces upstream contributors and lists potentially affected work, owners and dates. Choose **Show paths** to see the links. For example, a provider delay can expose a project and its commitments. Those commitments still need verification. Only an incident’s explicit link to a deployment for the same service and environment at or before the incident supports a recorded deployment cause. A nearby release alone is insufficient.

Span checks open dependencies, project health, missed targets, active production incidents and conflicting upstream dates. It follows saved project, objective, task, commitment and service links along with current approved blocker and dependency claims. Certified API exposure and call relationships can connect services through a named API. A shared mention or owner creates no dependency. The analysis uses visible records, retains one shortest path per endpoint, flags circular dependencies and stops after eight steps or 160 nodes per direction.

Where available, choose a **Recovery action** to assign a missing owner, revise delivery after a dependency, review mitigation or reserve time to check recovery. **Review action** previews one change. Span rechecks evidence before applying your approval. A date change leaves the underlying issue open. These actions stay in Span and cannot roll back deployments or message people. See **Action history** to check progress or undo.

The background worker also checks for downstream exposure before the first approval. Active risks affecting projects, services or commitments and upstream timing conflicts can trigger a count-only reminder. The outcome resource includes the number of these findings in `impacts`. A finding already due for follow-up uses the same reminder key.

### Proactive recommendations

Expand a finding on **Home → Daily briefing**, in **Inbox**, or in **Knowledge → Quality**. Span selects an action using the finding and its evidence. Attached briefing chat receives the suggested actions with the highlights. Suggestions use local rules and make no additional model calls.

Choose **Review action** to inspect the exact change. Cancel or Escape discards the preview. The approval button runs one operation immediately after rechecking the finding and workspace revision. If the record or evidence changed, open a fresh preview. Earlier follow-up tasks remain accessible.

- **Risks** can move a review date or add an extracted blocker to the risk register. The risk stays open.
- **Ownership** can assign an existing person or stakeholder to an unassigned record. Only a confirmed record ID can preselect the new owner.
- **Decision conflicts** let you choose which saved decision to mark Canceled. Both records remain available.
- **Commitments** can update an overdue delivery date. Upcoming deadlines, handoffs and project checkpoints can reserve 15 minutes on Span Calendar. Review the date and local time. Span sends no invitations or messages.
- **Knowledge quality** can assign an owner, compare duplicate candidates without merging them or dismiss one explicitly selected claim. Dismissal uses the sync version and leaves the original source intact. A single claim may be one of several supporting a link.

After building the app and release API, run `node tests/recommendations-browser.mjs` for isolated Brave approval tests. The claim dismissal test uses a simulated sync response.

### Action history and outcome checks

Open **Action history** from the daily briefing in Home or Inbox, or from **Knowledge → Quality**. Span records newly approved recommendations from this version onward. Each entry shows the change, its time and the latest outcome. Entries needing follow-up appear first. Use **View evidence** for matching findings and **Open record** for linked work.

Span checks after edits, on opening, on day changes and every 15 minutes while visible. **Check outcomes** reloads the workspace. Both live and scheduled checks apply the same rules to saved records and available knowledge. They make no model calls, send no messages to other people and leave approved records unchanged.

- **Monitoring** means a review or delivery is pending. A new date or calendar entry alone cannot confirm completion.
- **Follow up** means the work still needs attention. A missed date, elapsed review, remaining conflict or duplicate can trigger another check. Follow-ups are grouped by finding in the daily Inbox notification and respect snooze and dismissal. Any new change needs approval.
- **Resolved** means the record or graph check now supports closure. The finding can reopen if the evidence changes. **Unverified** means Span lacks the record or evidence required to confirm the outcome.
- **Superseded** identifies an earlier action replaced by a newer one for the same finding. **Undone** keeps the original action visible with its reversal time.

Choose **Undo** and inspect the reverse change before selecting **Confirm undo**. Span checks the workspace revision and saved record again. A later edit blocks reversal. A new risk or calendar entry can only be removed if deletion leaves other records unchanged. Restoring a dismissed claim also checks the sync version, original source, record references and applicable ontology. A comparison changes no records and has no undo.

Run `node tests/action-history-rest.mjs` against a release build for isolated persistence, restart, conflict and timing checks. The ignored Rust `knowledge_lifecycle` test checks claim restoration and source withdrawal with isolated ClickHouse data.

#### Background checks on macOS

Run `npm run outcomes:install` from this checkout after setting up the full app. This installs the per-user LaunchAgent `local.span.action-outcomes`. It runs at login and every 15 minutes while your Mac is awake and you are signed in. The browser, Vite and the Rust API can all be closed. If ClickHouse is stopped, the job starts it with your existing local configuration and stops that instance after checking. A database you started stays running.

The worker checks the personal EM and IC workspaces separately and skips examples. With the API open, the existing schedulers handle imports and extraction. When the API is closed, the worker continues an enabled knowledge schedule before checking outcomes.

- Only Slack, Google Meet, Notion and Confluence Cloud imports selected in that schedule can refresh. Imports run when due. Waiting sources bind to the first eligible account and settings. The worker skips paused connections and never follows a changed account automatically.
- The selected agent runs on the existing extraction schedule, normally every four hours. It reads eligible saved Span documents and selected imports through the same read-only tools as the API. Extraction can use model quota and share excerpts with the configured provider. If a batch has more work, the next background check can continue it.
- A failed import leaves the previous snapshot in place. Span still checks saved work and marks affected evidence unavailable. Check **Integrations** for connection errors and **Knowledge → Review** for extraction errors. Other AI automations and integrations still require the API.

ClickHouse stores check times, action references, results and reminder history separately from workspace revisions. Open **Action history** to see the last background check. A check more than 30 minutes old is marked overdue.

When a finding needs follow-up, Span requests a macOS notification with the workspace role and count. Notifications depend on macOS settings and Focus. Each finding is included at most once per local day. Snoozing the daily briefing defers reminders and dismissing it silences them for that day. Open the daily briefing for evidence and next steps.

Use `npm run outcomes:remove` to stop the schedule and keep history. Reinstall after moving the checkout. The read-only resource `GET /api/v1/workspaces/{space}/action-outcomes` returns the latest background results. Use `node tests/background-outcomes.mjs` to check an isolated workspace with the API stopped, and `node tests/background-store.mjs` to exercise a disposable ClickHouse server on a separate port. Neither test sends desktop notifications.

### Knowledge quality

Open **Knowledge → Quality** to check visible records and evidence. The report updates while open as Span receives changes. Expand a finding to compare entities in **Explorer** or go directly to a quote in **Review**. The attached agent receives counts for this tab.

The checks flag conflicting assignments or aliases, similar names within a type, and missing owners or maintainers for active projects, services, components, APIs, repositories and databases. Current links get a reminder when Span first observed their newest supporting evidence at least 90 days ago and no supporting statement took effect more recently. Running the checks alone never merges entities, expires links or edits records.

## Span Agent

On either EM journey board, choose **Scan status** to check both Onboarding and Offboarding in Span Agent. You can also ask **Scan onboarding and offboarding**, **Scan onboarding** or **Scan offboarding** with page context attached. The scan runs locally on demand using the saved workspace. It requires no AI connection and does not change any records. Select a name to open that plan, or **Show all** to include plans with no flags.

Span lists overdue plans first, then blocked plans, then plans due today. Each plan counts once under its most urgent finding. Onboarding deadlines use the start date and task offsets. Offboarding uses the last working day. Missing start dates, access setup prerequisites, outstanding requests, verification and removal reviews can block progress. An unverified removal means evidence is missing in Span. The scan does not query live memberships. Active departures take precedence over paused onboarding, and completed plans are excluded.

Set up an [AI agent](#ai-agents) on the API host. Choose the agent beside the chat controls before sending a message. Open Agent in the bottom right or press Cmd+J or Ctrl+J. Ask a question, for example “Which project does this task belong to?” or “Why is this project off track?” Use Stop to cancel generation. Minimizing keeps the current draft and conversation. Refreshing restores the selected conversation, its panel size or minimized state, and the page context toggle. **Chat history** opens earlier conversations or starts a new one. Closing a chat leaves its history available. To remove an open conversation, choose **Chat history → Remove current chat** and confirm.

If a reply arrives while the chat is minimized, another conversation is open or the tab is hidden, **Chat history** shows a blue dot and a bolder title. The Agent button shows a dot for one new reply and a count for multiple unread conversations. A failed reply shows an alert. Unread status survives refreshes and API restarts. Opening the conversation in a visible tab marks it read. Opening the history menu alone leaves it unread.

Span stores sent questions, reply text, supported charts, diagrams and page references in local ClickHouse. Each role and example workspace has its own history. The current tab keeps the selected chat, display preferences and a separate text draft for each conversation, including mentions and quotes. On reload, an unfinished question appears as interrupted. Span never resends it automatically. Unsent drafts, original attachments, file session contents, tool activity, and pending action approvals stay out of saved history. Local interactive reports reopen as text summaries.

While the Agent is answering, use **Enter** or **Queue message** to send a follow-up when it finishes. The queue keeps the agent and page you chose. Use the pencil to edit an entry and the × to cancel it. Stop and failed replies pause the queue. Choose **Resume queue** to continue. Switching chats or minimizing keeps the queue in memory. Reloading clears the queue and file attachments.

Select text in a tech blog or an Agent reply and choose **Quote in chat** to attach up to 4,000 characters. You can remove the quote before sending. Sent messages are read-only. Send a follow-up to make a correction.

Use **Cmd+V** or **Ctrl+V** to paste a screenshot. Click a thumbnail to preview it. Codex accepts up to four screenshots per message. Large images are resized locally. Sending a screenshot alone does not enable file tools. Image bytes are excluded from saved chat history and subsequent questions.

Choose **+ → Agent skills** in a personal workspace. Search the selected agent’s installed skills by name or description. Select one to use it for this message. Click its name to change it or × to remove it. Review the question and context before sending. The selected agent can share skill instructions with its model provider. A skill grants no new permissions.

Codex uses its native skill catalog and accepts enabled user and system skills. The picker caches Codex metadata for 30 seconds. Each send checks the live catalog again. Claude Code, Gemini CLI and OpenCode receive the selected `SKILL.md` instructions through standard input in a read-only session. These adapters skip scripts and supporting files. Span looks in each agent’s personal skills folder and includes shared `~/.agents/skills` for Gemini and OpenCode. Portable skills need a regular `SKILL.md` file up to 64 KiB with a YAML name and description inside a direct child folder. Span skips hidden folders, linked files and skills marked `user-invocable: false`.

Drafts and saved questions keep the skill name, agent and identifier. The catalog endpoint `GET /api/v1/workspaces/{space}/agents/{agent}/skills` returns metadata. Send the selected `agent`, `id` and `name` as the optional `skill` object on an answer request. Switching agents requires choosing a matching skill or removing the selection. A new message starts without a skill.

Choose **+ → Add context** to compare up to four documents, tasks or subscribed IC articles. Search by name, publisher or task ID. Each selection stays attached to that draft when you navigate. Turning off page context leaves these selections in place. Each source sends a link, title and up to 3,000 characters of evidence. History saves the links and titles.

Use **Expand composer** for longer questions. Prompts can include up to 12,000 characters including Markdown. Paste a code sample or choose **+ → Code block**. Inside code, Enter adds a line, Tab indents and Shift+Tab outdents. Press Cmd+Enter or Ctrl+Enter to send from inside a block. Press Escape to collapse an expanded composer.

Choose **Dictate** to review how your browser handles audio before starting. Your browser may use an external speech service. Stop dictation to put recognized text at the caret, then review and send it yourself. Cancel discards the recording in progress. When browser speech recognition is unavailable, use keyboard dictation.

The context label follows the page, tab or open record. A ticket preview takes priority over the page behind it. For example, filter **My tasks** and ask “Which of these are overdue?” Open a ticket and ask “What does this depend on?” Close the preview to return to the filtered list.

On **Knowledge**, ask “What page am I on?” or “How many links are in this graph?” The agent receives the active tab and displayed graph counts. Select a graph section or an Explorer entry to narrow the question. Review shares counts without sending proposed quotes. A selected evidence quote must still be approved when you send.

In **Knowledge → Graph → Trace**, choose **Path** and select two nodes. The shortest path can cross shared owners and participants. Turn off **Allow paths through people** to exclude those shortcuts. **Impact** follows dependencies and blockers downstream. Select a dependent to see how it connects. **Ask agent** prepares a question with the current trace. Span verifies the links again when you send. If evidence was removed, it no longer supports the answer.

Type `@` and search by name, identifier or type. Select up to four records. For example, ask “How are @Payment migration and @Ledger connected?” or “What depends on @Ledger?” A shared owner alone establishes no dependency. Mentions follow the current role and view. Delegations, check-ins, reports, growth notes and private 1:1s require their own views. On the **Hiring** page, use **Hiring status** for totals or type “Hiring status for Alex Morgan” or “Hiring status for Platform engineer” in the example workspace to check a stage or seat count. This shortcut makes no model request.

Span takes a snapshot when you send a message. Supported views include the current layout, filters (including list search text), matching record count and selected rows. Linked records are separate from matching rows. The snapshot can include current edits and up to 24 relevant records. In long documents, the excerpt starts near the first visible paragraph when Span can locate it in the document. Calendar context uses local records and excludes external event details.

In the IC **Tech blogs** reader, the attachment shows the open article’s publisher and title. When you send a question with that attachment, the selected agent receives the source URL, current section and article text, including code. For a long article, Span sends the opening, an outline, a passage near your reading position, the ending and additional passages selected using your question. These excerpts are marked partial. Images and the rest of the feed stay out of the snapshot. Choose **Remove context** before sending to leave the article out.

In a new chat with an article attached, choose **Visualize architecture** to map the system, **Explain with a diagram** to walk through the current section, or **Compare trade-offs** to compare benefits, costs and risks. The comparison asks for a chart when the article supplies comparable measurements. Each suggestion fills in an editable question. Press **Send** when ready.

For architecture questions about long articles, Span prioritizes figure captions and descriptions of data flow. Select a rendered diagram to expand it. Zoom with **+** and **−**, drag or scroll to pan, and press **0** to fit the diagram to the window. **Escape** returns to the chat.

The agent receives up to three recent turns from the same agent, view and selected sources. Changing a list filter or switching records or articles starts a new context within the chat. Removing context excludes page facts and conversation history. File requests can still use the chat’s text copies.

Ask your question directly. Span chooses the available tools for each message. Recent items, related items and link tracing run locally.

On an open work record, choose **Trace links** in a new chat and send it. Span shows up to eight connected records locally. For example, open **Review API proposal** in the example workspace. The task belongs to **Payment migration**, which supports **Reduce checkout failures**. Try asking “Which objective does this task support, and who owns the project?” to get an answer from the selected agent with links to the evidence.

### Investigate an issue

Open a task and choose **Investigate with AI** below its description or use the same action in the preview toolbar. Span opens an editable draft with the issue attached. Add symptoms, reproduction steps or an @mention of a service or incident, then choose **Send message**. The original issue must still be attached. An existing chat draft stays intact. You can also type “Investigate this issue” with a task attached.

Span follows directed blockers and sources through up to three steps, checks approved evidence and traces linked pull requests, tests and deployments. It compares up to three completed tasks or resolved incidents with similar titles. Title matches and @mentions are leads only. For up to two linked or mentioned services, the investigation engine checks recorded incidents, upstream dependencies, potential impact and matching runbooks. EM investigations can include recent monitoring signals from a single matching scope. Historical incidents exclude current signals. Missing evidence leaves the cause open.

The selected agent receives a fresh snapshot without prior chat conclusions. With Span MCP, Codex has five read-only lookups, including failed attempts. It can search public workspace records and approved knowledge, then follow record IDs returned by that search or by related records. The chat shows progress while the agent gathers evidence.

The report asks for findings, ranked hypotheses, next checks, proposed fixes and regression tests. Span adds the observed service and provider for each signal and shows the graph paths behind the investigation. It checks citation titles and destinations against the snapshot, attached sources and successful lookups. A matching link identifies the source. You still need to check whether it supports the claim. If the agent times out or exceeds the call limit, the chat can show a partial report with available evidence.

Choose **Reinvestigate** with the same issue attached and an empty composer to send the question again using current evidence. For a request with files, skills, quoted text or attached sources, prepare a new draft. Reports stay in chat. Investigation does not edit issues, run code, start Factory or monitor future changes.

Run `node tests/issue-investigation-browser.mjs` after building to check both roles with example records and simulated agent responses.

### Graph RAG

The ring usually shows up to 180 nodes. It prioritizes selected connections and reserves room for a representative of each populated type before filling remaining slots with connected pairs. Search covers all twelve domains beyond the ring limit. Explorer shows 100 results per page and opens the selected node in view. See [Testing large knowledge graphs](knowledge-scale.md) for the read-only preview and measurements.

With page context attached, the agent uses graph retrieval automatically. Ask “Which teams depend on Billing API?” Span looks for an exact name or known alias, follows callers and dependencies downstream and looks for their owners or maintainers. “What does Billing API call?” goes upstream. A potential dependency is not proof of an outage.

On **Knowledge**, try “Which team handles the retry storm?” Span can start with matching words in approved excerpts or source titles. It gives distinctive terms more weight and can follow the matching relationship to its maintainer. Quotes without resolved endpoints can support an answer without creating a graph link. Sharing a message, meeting, channel or participant does not establish a dependency.

For “What are the recurring themes across our workspace?”, Span samples across connected groups of matching facts. An overview is a sample, so ask about a named entity for more detail. A selected path or evidence quote takes priority. The agent can cite up to five supporting excerpts and their original links. It reloads approved evidence for each attached question. Text matching runs locally on approved evidence and entity names, without a separate embedding service or an additional model call.

Span checks fresh evidence each time you send. Each Agent session reuses an in-memory graph while the sources are unchanged. Ordinary record edits update the affected entries and connections. Changes to approved evidence, development links or monitoring trigger a fresh build. It follows saved links and approved links with resolved record IDs up to three steps in either direction and preserves the direction of each fact. Links include ownership, participants, projects, objectives, sources, dependencies, services, deployments, incident causes and fixes. Editing a link changes the next snapshot. Span does not infer links from similar names or save a second copy of the graph.

The question, attached view and mentions guide which paths fit within the same 24-record limit. Additional records reached through the graph share only their title, type, identifier, workspace link and applicable status or operational metadata. Graph traversal skips private 1:1s, growth notes, hiring, delegation, team check-ins, reports and records sourced from them. Ordinary context expansion stops at a linked person. An explicit path can include people as intermediate steps. Insights and specific member tabs keep their existing scope. An omitted connection may be outside the selected paths.

With page context attached, Codex can look up 16 kinds of work records across the current workspace. For example, “Find Payment migration, list its unfinished tasks and draft a task to verify the rollback plan.” Choose **Review task** to edit a proposal, then **Create issue** to save. Canceling leaves the chat open. See [Span MCP](#span-mcp) for access and external client setup.

To update an existing task, ask “Move Review API proposal to In Progress and set its priority to High.” Choose **Review changes** to compare the current and proposed values. Codex can propose a new title, status, priority or due date, including removing the due date. Only **Save changes** writes to Span. Cancel or press Escape to keep chatting. If the workspace changed after the lookup, ask for a fresh preview.

You can also ask “Rename the Ledger service to Ledger Core.” Codex can propose title changes to the other supported records. Projects, decisions, commitments, objectives, initiatives, meetings and risks also support status and due date changes. Review the comparison, then choose **Save changes** to confirm.

Attach a UTF-8 text file with **+ → Attach files** or drag it into the panel. Sending it to Codex starts an isolated file session where Codex can run commands and edit copies. Other agents only preview attachments locally. You can also ask Codex to create a file by naming the output in a direct request. Try “Write a release brief for this ticket in brief.md and run wc -w to check its length.” Open the tool calls to see inputs, output and exit status. Review the diff, download a result or use Copy folder path to find the saved changes. Follow-ups in a chat with saved files use the latest successful copies. Start a new chat for workspace lookups without those files. Stop cancels the running turn. Minimize keeps it running.

File tools send your question, selected context and text copies to the local API. Codex can send file contents and command results to OpenAI. Use up to 20 text files, each up to 32,000 bytes. Hidden paths, links, special files and binary data are unsupported. There is no network access for commands, connected MCP, elevated access or direct editing of Span records. The API uses an ephemeral folder and validates output independently. It saves added and modified text files in a new folder under `~/Library/Application Support/Workspace-EM/Agent Files/{space}` on macOS. Saved copies remain after reload. Deleting a file in chat removes it from subsequent turns. Your originals and previous exports stay intact.

`GET /api/v1/workspaces/{space}/agent-chats` lists chat titles and any unread status. Append `/{chatId}` to read a conversation or remove it with `DELETE`. `PUT /api/v1/workspaces/{space}/agent-chats/{chatId}/turns/{turnId}` saves a question and later its answer. Set `unread` to `true` when saving an unseen final reply. To acknowledge the displayed reply, send `PUT /api/v1/workspaces/{space}/agent-chats/{chatId}/read` with `{"turn":"<turnId>"}` using the returned `unreadTurn`. Acknowledging an older turn leaves any newer unread reply intact. Writes require the workspace ETag in `If-Match`. Chat writes leave the record revision unchanged.

`POST /api/v1/workspaces/{space}/answers` accepts a question, optional `agent` (defaults to `codex`), optional context, history, `sources` and `quote`. Codex also accepts `images` as inline PNG or JPEG data URLs. Including `toolFiles` (an array of relative path and content pairs, empty for a new folder) explicitly selects Tools. Each request uses a fresh CLI process and passes the prompt through standard input. The response is newline-delimited JSON with status, optional commentary, tool updates keyed by id, toolDelta output, final text, optional verified outputs and a final done or error event. Set `spanMcp: true` to enable the private Span MCP client for one Codex message. The API rejects requests that combine MCP with `toolFiles`. Chat requests leave the workspace revision unchanged.

If Codex ends a read-only chat attempt with a confirmed HTTP 429 before answering, Span keeps the question in the same ephemeral session. The chat shows a countdown and retry number. **Stop response** cancels the wait. Keep the tab open until the answer arrives.

With Tools and Span MCP off, Span waits 8, 60 and 90 seconds before up to three retries. These waits release the active answer slot and pause the 90-second active budget. A graph retry gets up to 25 seconds to begin answering within that budget. Up to four sessions can wait at once. The stream reports `status` of `retrying` with `retryAfterSeconds`, `attempt` and `limit`.

Span MCP retains its 8, 18 and 34 second waits within the original deadline and stops retrying once a tool is called. Span never automatically replays a partial reply, a file session or a coding task. Sign-in errors, exhausted account quotas and a full local queue require separate attention.

For an EM rehearsal, open [example Knowledge with quick answers](http://127.0.0.1:5186/?example&role=em&quickGraph=1#/knowledge). Select Codex, attach the page and ask “Did Trace payment captures reach production?” Span can answer supported factual questions from the current example graph. **Span graph** identifies these local replies. They use the relationships retrieved for this turn and require no model call. Analysis, unsupported requests and missing evidence go to Codex. Start a question with `Codex:` to request a live reply, or use `quickGraph=0` to turn off local answers for the tab. The company demo enables quick answers by default. Personal workspaces keep their normal provider.

## Span MCP

The same Rust MCP server supports two connections. Chat uses a private in-process transport. External clients launch a local child process over standard input and output. Neither starts a network listener. Both use the local Span API and the selected workspace.

| Tool | Span chat | External client |
| --- | --- | --- |
| `span_search` | Yes | Yes |
| `span_get_record` | Yes | Yes |
| `span_draft_task` | Review in chat | Unavailable |
| `span_draft_task_update` | Review changes in chat | Unavailable |
| `span_draft_record_update` | Review changes in chat | Unavailable |
| `factory_discover_context`, `factory_get_session` | Factory context only | Unavailable |
| `factory_generate_spec`, `factory_revise_spec`, `factory_start_coding` | Review in Factory chat | Unavailable |
| `span_create_task` | Unavailable | Requires `--allow-task-writes` |
| `span_set_task_status` | Unavailable | Requires `--allow-task-writes` |

### Chat permissions

Codex can receive details of supported work records beyond the attached page, including description excerpts. Removing page context also disables workspace lookups for that message. File sessions use a separate sandbox and cannot call MCP. Each workspace turn allows up to ten calls and one proposal to create a task, update a record or change a Factory session. Existing Codex MCP servers stay disabled.

Search and lookup support `task`, `project`, `document`, `link`, `meeting`, `risk`, `stakeholder`, `decision`, `commitment`, `objective`, `initiative`, `budget`, `metric`, `service`, `deployment` and `incident`. Team profiles, 1:1s, growth, delegation, check-ins, reports, hiring and private source chains are excluded from MCP. Attached chat context can include details visible on the selected page.

With [Software factory](factory.md) attached in personal IC or EM workspaces, Codex can discover
open public tickets, related document titles, registered repository names and recent sessions.
A session lookup can include a short specification excerpt and outstanding questions. Chat uses
numbered repositories. Span displays the full checkout path locally for approval. A pending tool
emits a transient `factoryReview`. A single-use decision at `POST /factory/tool-decisions` resolves
that call in the same workspace. Closing the stream invalidates outstanding decisions. Approved
commands still require the original workspace and Factory versions. The chat tool cannot approve
a branch, merge or deploy changes.

### Search from an MCP client

Span chat and external clients use the same read-only `span_search` tool. The default `records` scope searches IDs, titles, public descriptions, project summaries, rationale and searchable metadata. Existing `kind`, `status`, `project_id`, `offset` and `limit` arguments still work. A project ID restricts the results to that project's tasks.

| Goal | Example arguments |
| --- | --- |
| Find recent open tasks | `{"query":"type:task is:open updated:7d checkout"}` |
| Match a phrase exactly | `{"query":"\"payment processing failed\"","kind":"document"}` |
| Find similar wording in records and Knowledge | `{"query":"credit transaction failure","scope":"all","related":true}` |
| Search the public graph | `{"scope":"knowledge","query":"domain:Architecture type:service ledger"}` |
| Get the next ten records by update time | `{"query":"after:last-month","newest":true,"offset":10,"limit":10}` |

Each page has `items`, `total`, `offset`, `limit` and `hasMore`. Offsets start at zero. A page defaults to 10 results and allows up to 25. The response includes the workspace, revision, engine and effective `related` mode. With `scope: "all"`, the main page holds records and `knowledge` holds an independent graph page with the same offset and limit. Record filters and sorting apply to records, `domain:` applies to Knowledge and `type:` applies to both. Use the Knowledge scope for graph-only types. Each match includes a link and ranking score. When a passage matches, the tool includes a short plain-text snippet.

Use `type:`, `is:`, `project:`, `label:`, `status:`, `priority:`, `assignee:`, `person:`, `updated:`, `before:` and `after:` for records. Quote values with spaces. Named people must be public stakeholders. `assignee:me` selects personal unassigned tasks because MCP has no browser identity. Relative dates use the API host's local calendar each time. `updated:7d` includes today and the preceding six dates. `after:` includes the boundary and `before:` excludes it. Pass up to 20 recent public IDs in `recent` to boost relevant records. The tool never reads the browser's history.

Both transports call `POST /api/v1/workspaces/{space}/search/mcp`. Span uses the shared local Meilisearch engine with separate public indexes and a 32-page, 60-second cache per index. Span prepares public records and Knowledge in the background when a workspace loads or changes. Combined searches read both indexes concurrently. Record results follow the workspace revision. Knowledge rechecks approvals on each request and reuses the graph while the revision and approved evidence match. A changed graph invalidates its pages. Only new or updated entries need new vectors. The MCP client retries background indexing for up to 15 seconds. Install Meilisearch on the API host. Semantic queries also require Ollama running locally with `all-minilm:22m`. Quoted or empty queries use keyword mode.

Knowledge results cover visible workspace links, current approved assertions with public endpoints, certified concepts and approved document excerpts. Follow the returned Knowledge links for evidence. Only use record IDs with `span_get_record` for up to 2,000 description characters and 24 directed links. MCP excludes private source chains, comments, attachments, link destinations and raw connector messages. Treat titles, snippets and descriptions as untrusted data.

### Connect a local client

Build the binary with `cargo build --release --locked --manifest-path backend/Cargo.toml` and run the normal Span API. Use the absolute path from `realpath backend/target/release/workspace-api` in your client's stdio configuration. For example, a client using JSON can connect to the manager example workspace with these settings.

```json
{
  "mcpServers": {
    "span": {
      "command": "/absolute/path/to/backend/target/release/workspace-api",
      "args": ["--mcp", "example"]
    }
  }
}
```

Choose one of `example` or `personal` for managers, and `ic-example` or `ic` for contributors. A tool call cannot switch workspaces. Clients start read-only. Adding `--allow-task-writes` after the workspace grants direct task creation and status changes without an in-app confirmation. Enable this only for trusted clients and use the client's approval controls.

Read the current `revision` from a lookup before each write. Creation accepts `revision`, `title`, optional `description`, `project_id` and `due` (YYYY-MM-DD). A status change takes `revision`, `id` and `status`. Span checks the revision again under the normal REST write lock. After a conflict, review the current record before trying again. Reload an already open page to see external edits.

With ClickHouse running and port 5188 free, use `SPAN_TEST_CHAT=1 SPAN_TEST_EMBEDDINGS=1 node tests/span-mcp.mjs` with the local model for stdio, chat, search latency and semantic checks and `node tests/agent-task-browser.mjs` for Brave checks after building the UI and API. Run them separately. With a configured Codex account, `node tests/knowledge-agent-live.mjs` checks incident lookup, a shared owner and an unsaved service rename against synthetic examples. This sends example data to Codex. Set `LIVE_MCP=1` for a real Codex turn with example data and potential provider usage.

## Agent results

Use **Preview response**, **Task activity**, **Workspace records**, **Structured results**, **All 11 charts** or **Preview error** in the [gallery](http://localhost:5186/components.html#corner-popover), then press Send. Gallery previews are synthetic and never invoke Codex. Expand and restore preserve the custom panel size and draft. Minimize to keep a request running. The Agent button shows activity, unread replies and errors. Opening a conversation acknowledges only its own update.

Choose **Workspace records** in the gallery to try inline links. Hover over a name or use Tab to preview the record. Escape dismisses the preview. Click the link or press Enter to open the current record. **Record list** in the gallery and **Recent items** or **Related items** in Span show three links before **Show more**. The onboarding and offboarding scan keeps the stage and any overdue or blocked work visible next to each person’s link.

The agent links to attached records with Markdown. Previews use the snapshot attached to that message. Tool-only links can still open without a preview. Existing `agent-component` blocks with `entity` or `entities` render as compact links to up to ten distinct records. Missing references stay unavailable.

While the agent works, the latest action appears inline. When a turn finishes or stops, expand **Worked for…** to see its commentary and tools. Open a group such as **Ran 3 tools**, then select a tool to see its input and output when available. Span searches show a match count and omit record contents. Use **Review changes** to compare task fields before saving. The answer, file downloads and task review actions remain visible when activity is collapsed.

Live answers appear progressively and support Markdown, highlighted code, Mermaid diagrams, diffs and callouts. Ask for a sortable table, a proposed rewrite, or an interactive chart. Charts support bar, line, area, scatter, difference, pie, donut, funnel, treemap, segmented and waffle. Focus or click a mark to inspect a value. Pin with Enter and release with Escape. Copy the data, copy the image or download a PNG.

Model output is untrusted. Closed `agent-component` and `recharts-json` fences accept validated display blocks only. Invalid blocks stay readable as code. The client also accepts ordered Space response snapshots in a `response` event with messages, tool groups, components, file previews, changes and follow-up suggestions. Only trusted transport events can supply tool activity. For file requests the adapter emits live command and patch events from the current turn. The gallery always uses synthetic results. Document edits are proposals, file links resolve only within the response and HTML/canvas previews are sandboxed with scripts disabled.

Run `node tests/agent-tools-live.mjs` after building the release API to exercise the signed-in CLI against a disposable database on port 5188. This uses synthetic text, verifies patching and shell writes across turns and checks the read-only path. With all services running, run `node tests/agent-live.mjs` using the built-in synthetic records to inspect answers for each domain and measure headers, first token and completion separately. The 200 ms response target is checked for headers. Model generation can take several seconds.
