# Security and privacy

Span is a personal, single-user application. Run it on a computer and OS account you trust. Keep Vite, the Rust API and ClickHouse bound to loopback. Do not expose these ports through a public tunnel, shared reverse proxy or port forwarding.

## Data and credentials

- The database launcher stores its data, configuration and generated password under `~/Library/Application Support/Workspace-EM/`. Treat the entire directory and its backups as sensitive.
- The Rust API runs Meilisearch on a private loopback port with a random key and analytics disabled. Its temporary `span-search-*` directory contains searchable text and optional vectors. Normal API shutdown removes it. A crash can leave those files on disk. The browser sends visible graph labels, aliases, relationships and approved evidence to the local API for a separate Knowledge index. **Include related results** sends passages from searchable records or Knowledge entries and your query to local Ollama on port 11434. Use only a trusted local Ollama server.
- [Agent chat history](docs/agents.md#span-agent) is stored locally in ClickHouse, separately for every workspace. Questions and answers can contain private records and text quoted from files. Removing a chat hides the thread from history. Earlier versions can remain in the append-only log and backups. Reloading a chat makes no model request. Draft text, mentions and quotes are held in browser session storage per workspace and conversation. Pasted screenshots stay in memory until sent to Codex and are excluded from stored messages. The answer may describe their contents.
- Explicitly saved search names, queries, filters, display settings and the optional assignee identity remain in browser local storage for each workspace. Search results are excluded. Delete saved searches from the bookmark menu or clear site data to remove these preferences.
- The example workspace uses separate tables. Use it for demonstrations. Check that the URL contains `?example` before creating screenshots or reproducing a bug.
- Integrations are optional. Connected services can store private content and metadata locally. Review each provider's permissions and [sync behavior](docs/integrations.md#app-connections) before connecting. Some features use macOS Keychain or the active GitHub or Codex CLI session.
- [AI sync](docs/agents.md#ai-sync) and [Span Agent](docs/agents.md#span-agent) can send selected information to an external model. Review context, attachments and destinations before using these features. Publishing a record can write to an external service.
- Vite serves files in `public/` directly and includes them in builds. Keep credentials, tokens, exported records, design captures and private images out of this folder, even if Git ignores them.

## Reporting a problem

Use a private channel agreed with the maintainer. A public reporting channel has not been configured. Do not post sensitive findings, personal records, OAuth files or raw logs in a public issue. Include the affected version, platform, expected behavior, observed impact and minimal reproduction using synthetic data. If a real credential was exposed, revoke it at the provider before sharing a reproduction.
