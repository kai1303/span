# Codex CLI adapter

Read this file and all ancestor RULES.md files before editing. Add and read rules before using new folders.

Keep one ephemeral session per question. Use the CLI's existing sign-in and standard I/O. Never log questions, credentials, configuration or raw events or pass workspace content as command arguments.

Ask is read-only. Only explicit Tools requests may run commands or edit copies in an isolated chat folder. Verify the permission profile and working root before starting. Disable network, elevation, MCP, hooks and integrations. Trust only current-turn CLI events for activity. Never forward reasoning or raw protocol data. Check output files independently of model claims. Test failures, interruption, path isolation and real tool results with synthetic data.
