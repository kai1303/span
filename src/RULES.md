# Application

Before touching files here, read this file and the ancestor RULES.md files. Create and read rules in any new subfolder first.

Compose the shell from bounded contexts. Keep business rules independent of React and the HTTP adapter. Put behavior shared across contexts in the shared kernel only when its meaning is identical.

Keep each file focused on one responsibility. Match adjacent conventions. Use Prettier with single quotes, no semicolons and a print width of 110 for TypeScript.
