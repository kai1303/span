# Collection views

Before touching files here, read this file and the ancestor RULES.md files. Create and read rules in any new subfolder first.

- Keep list filters and layout selection local to each page. Send edits through the shared save callback.
- Read domain-specific labels and workflow rules from the owning domain. Never write directly to a database or browser storage.
- Preserve keyboard access, narrow layouts and distinct empty and no-match states.
- Run `npm run build` and check list, board and timeline behavior when changing these views.
