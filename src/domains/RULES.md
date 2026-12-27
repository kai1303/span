# Bounded contexts

Before touching files here, read this file and the ancestor RULES.md files. Create and read rules in any new subfolder first.

Each context owns its terms, validation, selectors and UI. Import explicit contracts or pure queries across boundaries. Keep React and persistence out of domain policies. Cover decisions with small tests.

Keep each file focused on one responsibility. Match adjacent conventions. Use Prettier with single quotes, no semicolons and a print width of 110 for TypeScript.
