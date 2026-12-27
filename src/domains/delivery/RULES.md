# Delivery

Before touching files here, read this file and the ancestor RULES.md files. Create and read rules in any new subfolder first.

- Keep project health, dependency validation and roadmap calculations independent of React and storage.
- Link projects using stable IDs. Check for dependency cycles when saving or reopening risks.
- Use the shared editor and navigation callbacks. Keep date calculations consistent with inclusive local calendar days.
- Run `node --test tests/delivery.test.mjs` after changing delivery rules.
