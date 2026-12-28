# ![Span — A personal workspace for engineers and engineering managers](docs/span.png)

<p align="center">
  <a href="#try-it-locally"><strong>Quick start</strong></a> &nbsp; · &nbsp;
  <a href="#a-monday-in-span">Product tour</a> &nbsp; · &nbsp;
  <a href="docs/integrations.md">Integrations</a> &nbsp; · &nbsp;
  <a href="docs/development.md">Developer guide</a>
</p>

**Span** brings your calendar, team, projects and production history into one local workspace. Start the day by spotting a meeting conflict, prepare for a 1:1, then follow a failed deployment back to the incident it caused.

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

For workspace Search, install Meilisearch with `brew install meilisearch`. The Rust API starts its own private process on demand. For optional semantic search, run Ollama on localhost and install the model with `ollama pull all-minilm:22m`. See [Search](docs/workspace.md#search).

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

At 9:40, [Home](http://localhost:5186/?example#/home) shows that Maya’s 1:1 overlaps the release review by 15 minutes. The afternoon has a two-hour opening. Use **Plan focus time** to protect it, then check what needs attention.

| Where is the migration stuck? | What should Leo and I discuss? |
| --- | --- |
| [![Roadmap with Payment migration expanded to show overdue commitments and a blocker](docs/roadmap.png)](docs/roadmap.png) | [![Leo’s growth review with self and manager ratings side by side](docs/growth.png)](docs/growth.png) |
| Open [Roadmap](http://localhost:5186/?example#/roadmap) and expand **Payment migration**. The launch forecast is overdue and provider certification is still pending. | Open [Leo’s growth review](http://localhost:5186/?example#/team/leo?tab=growth). Compare the two leadership ratings and review the evidence before your next 1:1. |

### Which releases needed intervention?

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/dora.png">
  <img src="docs/dora.gif" width="100%" alt="Span switches between deployment frequency, lead time, failure rate, recovery time and rework rate for the same 30 days.">
</picture>

Open [DORA metrics](http://localhost:5186/?example#/metrics?view=dora) and switch from **Frequency** to **Failure rate**. Find Checkout API `v2.51.0` and open **Elevated checkout latency** to inspect the incident. The [operations guide](docs/operations.md) explains how Span calculates all five metrics.

## Keyboard shortcuts

| Action | Keys |
| --- | --- |
| Search, navigate or create | <kbd>⌘</kbd> + <kbd>K</kbd> or <kbd>Ctrl</kbd> + <kbd>K</kbd> |
| Preview a focused record | <kbd>Space</kbd> |
| Create a task | <kbd>C</kbd> |
| Create a project or document | <kbd>N</kbd> then <kbd>P</kbd> or <kbd>D</kbd> |
| Go to Projects | <kbd>G</kbd> then <kbd>P</kbd> |

## Guides

- [Workspace](docs/workspace.md) — Edit records, select multiple rows and find your local data.
- [Integrations](docs/integrations.md) — Connect calendars and repositories, then review outgoing changes in the Outbox.
- [Agents and automations](docs/agents.md) — Prepare meeting briefs, review suggestions and understand what context an agent receives.
- [Operations](docs/operations.md) — Register services, import releases and link incidents to deployments.
- [Development](docs/development.md) — Explore the REST API, reuse components and run the Brave test suite.

---

**Local preview** · No open-source license has been selected. [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY.md)
