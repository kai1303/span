# Workspace

Before touching files here, read this file and the ancestor RULES.md files. Create and read rules in any new subfolder first.

Use domain-driven design and REST resource semantics. ClickHouse is the only database. Keep the app personal, local and dark. Keep examples separate from private records. Run npm test and npm run build after changes.

Keep each file focused on one responsibility. Match adjacent conventions. Use Prettier with single quotes, no semicolons and a print width of 110 for TypeScript.

Use Rust for the backend. Benchmark each REST operation against a strict response target below 200 ms. Check representative requests through the real storage path. Report latency distributions, misses and scope.

Use the Workspace design system for every user-facing component. Before introducing a new component, check the gallery and existing building blocks. Research missing behavior, add the reusable control and a gallery example, then consume it. Domain modules own composition and behavior, while shared visuals belong to the design system.
