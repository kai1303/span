# Risk review

Read this file and the ancestor RULES.md files before working in this folder.

- Keep risk assessment, filtering, sorting and dependency direction independent of React and storage.
- Use the same filtered records for counts, rows, board and map. Preserve stable project and owner IDs.
- Compose Workspace design-system controls. Route edits through the shared save and creation callbacks.
- Test relationships, resolution, review dates and filter combinations with isolated fixtures.
