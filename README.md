# ![Span — A personal workspace for engineers and engineering managers](docs/span.png)

<p align="center">
  <a href="#try-it-locally"><strong>Quick start</strong></a> &nbsp; · &nbsp;
  <a href="#a-monday-in-span">Product tour</a> &nbsp; · &nbsp;
  <a href="docs/integrations.md">Integrations</a> &nbsp; · &nbsp;
  <a href="docs/development.md">Developer guide</a>
</p>

**Span** brings your calendar, team, projects and production history into one local workspace. Its knowledge graph connects the work to the people responsible for it. Start with an overdue decision on Home, see which commitments it affects and review a proposed fix.

Built with React, TypeScript and Motion, a Rust API and ClickHouse. Designed for one person on one machine.

## Try it locally

### Explore the design system

With Node.js 24 or newer, run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the [interactive component gallery](http://localhost:5186/components.html). Try a date picker, edit a record or open the [New project dialog](http://localhost:5186/components.html#overlays). The gallery needs no API, database or connected accounts.

### Run the full app

The full setup has been tested on macOS. Some integrations use macOS Keychain. Install [rustup](https://rustup.rs/) for the [pinned Rust toolchain](rust-toolchain.toml) and put the `clickhouse` executable on your `PATH`.

For workspace Search, install Meilisearch with `brew install meilisearch`. The Rust API starts a private process in the background at startup and keeps the keyword indexes current after saves. For optional semantic search, run Ollama on localhost and install the model with `ollama pull all-minilm:22m`. See [Search](docs/workspace.md#search).

Run `npm ci` if you skipped the gallery. Start each service in its own terminal, in order. Wait for each one to be ready before starting the next.

| Command | Service | Port |
| --- | --- | ---: |
| `npm run db` | ClickHouse with a generated local password | 18123 |
| `npm run api` | Rust API and table initialization | 5187 |
| `npm run dev` | Vite and the API proxy. Reuse the gallery server if running. | 5186 |

Open the **[example workspace](http://localhost:5186/?example)** and choose **Engineering manager** to follow the tour. Choose **Individual contributor** to plan focus time, review your projects and draft a standup. Each role has its own records, example data and connections. Switch workspaces with **IC** or **EM** in the sidebar. In your [IC workspace](http://localhost:5186/?role=ic#/home), use **Connect apps** to set up your accounts.

> [!IMPORTANT]
> Keep all three services on loopback. Review [local storage](docs/workspace.md#local-data) and [security](SECURITY.md) before adding private records. Optional integrations and AI agents can send data to external services.

For independent quarterly reviews, see [Self-assessment links](docs/assessment-links.md).

## A Monday in Span

### What’s holding up Payment migration?

Open [manager Home](http://localhost:5186/?example&role=em#/home). Under **Your priorities**, hover over **Choose the cutover window** or focus it with <kbd>Tab</kbd>. The graph highlights the overdue decision and its connections. Move to another priority and the highlights fade between them while the graph stays in place.

[![Home highlights the cutover decision and its links to Payment migration and the team. Red dots mark records that need attention.](docs/home-priorities.png)](docs/home-priorities.png)

1. Expand **Provider certification pending**. Under **Potential impact**, inspect the affected tasks and commitments. Choose **Show paths** to see how each one connects to the risk.
2. Open **What if** to try a different deadline or dependency without saving it. For a suggested action, choose **Review action** to see exactly what you would approve. [Action history](docs/agents.md#action-history-and-outcome-checks) tracks the result and shows when you can undo a change.
3. Scroll to **Project health** and select **Payment migration**. The bottom-right preview lists open tasks, risks and upcoming deadlines. Click outside to close it, then select **Maya Chen** under **Team & 1:1s** to see her open actions and next meeting.

The example works with built-in records. In your personal workspace, you can also [schedule knowledge extraction](docs/agents.md#knowledge-extraction) from [selected Slack channels and threads](docs/integrations.md#personal-slack-history) or mentions, Google Meet transcripts and selected Span documents. You choose the sources and agent before extraction starts.

### How should I plan the day?

At 9:40, Home shows that Maya’s 1:1 overlaps the release review by 15 minutes. The afternoon has a two-hour opening. Use **Plan focus time** to protect it. Before the meeting, open [Team → People intelligence](docs/workspace.md#people-intelligence) and select a ribbon in **Contribution flow** to see the completed tasks behind it.

| Where is the migration stuck? | What should Leo and I discuss? |
| --- | --- |
| [![Roadmap with Payment migration expanded to show overdue commitments and a blocker](docs/roadmap.png)](docs/roadmap.png) | [![Leo’s growth review with self and manager ratings side by side](docs/growth.png)](docs/growth.png) |
| Open [Roadmap](http://localhost:5186/?example#/roadmap) and expand **Payment migration**. The launch forecast is overdue and provider certification is still pending. | Open [Leo’s growth review](http://localhost:5186/?example#/team/leo?tab=growth). Compare the two leadership ratings and review the evidence before your next 1:1. |

### Which releases needed intervention?

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/dora.png">
  <img src="docs/dora.gif" width="100%" alt="Span switches between deployment frequency, lead time, failure rate, recovery time and rework rate for the same 30 days.">
</picture>

Open [DORA metrics](http://localhost:5186/?example#/metrics?view=dora) and switch from **Frequency** to **Failure rate**. Find Checkout API `v2.51.0` and open **Elevated checkout latency** to inspect the incident. Open **Agent → Investigate infrastructure** on the incident to inspect the dependency chain and matching runbook. In your personal EM workspace, open **Extensions → Infrastructure → Integrations** to [discover Kubernetes services](docs/operations.md#connect-live-infrastructure) and add Argo CD, VictoriaMetrics and Grafana signals. Use the Telemetry and AWS tabs to [investigate with logs, traces, routes and cloud health](docs/operations.md#investigate-with-logs-traces-routing-and-aws).

### Infrastructure extension

[Open the example topology](http://127.0.0.1:5186/?example&role=em&infra=expanded#/infrastructure?view=topology). **Infrastructure → Topology** shows the same graph as Knowledge with the Infrastructure tabs and filters in place. Select a service to inspect dependencies, owners and runbooks or investigate alerts. In the personal EM workspace, enable the extension to monitor up to eight Kubernetes context and namespace pairs. Filter the map by environment or cluster, and pause or disconnect each source independently. [Setup and limits](docs/operations.md#connect-live-infrastructure).

## Keyboard shortcuts

| Action | Keys |
| --- | --- |
| Search, navigate or create | <kbd>⌘</kbd> + <kbd>K</kbd> or <kbd>Ctrl</kbd> + <kbd>K</kbd> |
| Preview a focused record | <kbd>Space</kbd> |
| Create a task | <kbd>C</kbd> |
| Create a project or document | <kbd>N</kbd> then <kbd>P</kbd> or <kbd>D</kbd> |
| Go to Projects | <kbd>G</kbd> then <kbd>P</kbd> |
| Go to Profile | <kbd>G</kbd> then <kbd>M</kbd> |

## Guides

- [Workspace](docs/workspace.md) — Edit records, select multiple rows and find your local data.
- [Integrations](docs/integrations.md) — Connect calendars and repositories, then review outgoing changes in the Outbox.
- [Agents and automations](docs/agents.md) — Prepare meeting briefs, review suggestions and understand what context an agent receives.
- [Operations](docs/operations.md) — Register services, import releases and link incidents to deployments.
- [Development](docs/development.md) — Explore the REST API, reuse components and run the Brave test suite.

---

**Local preview** · No open-source license has been selected. [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY.md)
