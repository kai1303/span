# Ingestion

Before touching files here, read this file and the ancestor RULES.md files. Create and read rules in any new subfolder first.

Isolate source mapping and validate incoming values. Keep provider credentials outside source and logs. Use stable identifiers for retries and write only to ClickHouse.

Keep each file focused on one responsibility. Match adjacent conventions. Use Prettier with single quotes, no semicolons and a print width of 110 for TypeScript.
