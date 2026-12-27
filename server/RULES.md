# HTTP and persistence

Before touching files here, read this file and the ancestor RULES.md files. Create and read rules in any new subfolder first.

Expose versioned resource routes. Validate untrusted inputs and enforce preconditions before writes. Keep credentials and query text server-side. Use fixed SQL with ClickHouse only. Write related changes in one batch. Keep sample data isolated.

Keep each file focused on one responsibility. Match adjacent conventions. Use Prettier with single quotes, no semicolons and a print width of 110 for TypeScript.
