# Contributing to Span

Span is currently in local review. The project license and contribution terms are still undecided. Keep proposed changes local for now.

## Start with a small change

1. Read [AGENTS.md](AGENTS.md), [RULES.md](RULES.md) and the rules in the folders you will change.
2. Follow the [setup guide](README.md#try-it-locally). Use the example workspace for manual checks. Personal workspaces can contain private notes and connected accounts.
3. Keep a change focused on one workflow. Describe what a user should see and give a short way to reproduce it with sample data.

## Where changes belong

| Area | Location |
| --- | --- |
| Shared React components and motion | `src/design-system/` |
| Interactive component gallery | `src/Library.tsx` and example files in `src/` |
| Application screens and domain logic | `src/domains/` |
| Application shell and editors | `src/shell/` and `src/editor/` |
| HTTP handlers, domain rules, persistence and integrations | `backend/src/` |
| Optional local ingestion | `server/ingestion/` |
| Node tests and HTTP fixtures | `tests/` |

Use the shared design system for controls. Include a gallery example for a new primitive. Check keyboard focus, reduced motion and narrow layouts. Keep fixtures synthetic and independent of external accounts. Run integration tests against isolated test databases.

## Check a change

From the repository root after installing dependencies, run the following.

```sh
npm test
npm run build
cargo fmt --manifest-path backend/Cargo.toml --check
cargo clippy --locked --manifest-path backend/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path backend/Cargo.toml
```

For database changes, run `npm run db` in another terminal. Leave port 5188 free, keep the live GitHub smoke test disabled and run the following.

```sh
npm run test:integration
cargo test --locked --manifest-path backend/Cargo.toml -- --ignored --skip live_public_read --test-threads=1
```

For REST changes, follow the [benchmark instructions](docs/development.md#architecture-and-checks). For screenshots, use sample records and crop out account details. Keep secrets, provider responses, local exports and reference captures outside the source tree. See [Security](SECURITY.md) and [Third-party materials](THIRD_PARTY.md).
