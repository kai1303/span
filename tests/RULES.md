# Tests

Before touching files here, read this file and the ancestor RULES.md files. Create and read rules in any new subfolder first.

Prefer deterministic tests with the Node test runner. Use fixtures for domain cases and isolated data for HTTP tests. Never change a real workspace to run tests.

Keep each file focused on one responsibility. Match adjacent conventions. Use Prettier with single quotes, no semicolons and a print width of 110 for TypeScript.
