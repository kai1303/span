# HTTP adapter

Read this file and all ancestor RULES.md files before editing. Create and read rules first in each new maintained subfolder.

Keep the versioned loopback API separate from storage and domain policy. Require the current workspace revision for writes and keep the revision check and append under the same writer lock. Return problem details for errors and keep storage diagnostics private. Test request boundaries without personal data.
