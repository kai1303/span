[← Span](../README.md)

# Integrations and publishing

Choose [IC integrations](http://localhost:5186/?role=ic#/integrations) or [EM integrations](http://localhost:5186/?role=em#/integrations). Each workspace manages its own connections, sync settings and Outbox. Both use the Google desktop OAuth application installed on this Mac. Sign in to Google separately for each workspace. Local AI tools use the existing CLI sign-ins on this Mac. Review [security](../SECURITY.md) before granting access. The example workspace runs without connected accounts.

[App connections](#app-connections) · [GitHub](#github) · [Google Calendar](#google-calendar) · [Publishing from Span](#publishing-from-span)

## App connections

Open **Integrations** from the sidebar. The map, cards and setup dialogs use bundled [Iconify SVG Logos](https://www.npmjs.com/package/@iconify-icons/logos). Click an app to choose data and destinations. A connection becomes active after its first successful read. The moving signals illustrate enabled routes. They do not trigger network requests.

| App | Setup | Recent data |
| --- | --- | --- |
| [Linear](https://linear.app/developers/graphql) | Personal API key with read access | Up to 40 assigned issues by last update, latest project update and cycle progress |
| [Slack](https://docs.slack.dev/reference/methods/search.messages/) | User token with `search:read` | Up to 40 mention search results, with optional links. Follow up today opens an editable task due today. |
| [GitLab.com](https://docs.gitlab.com/api/merge_requests/) | Numeric project ID and token with `read_api` access | Six recently updated merge requests. Selecting both states reads three open and three merged. Descriptions are optional. |
| [Confluence Cloud](https://developer.atlassian.com/cloud/confluence/rest/v2/api-page/) | HTTPS tenant origin such as `https://company.atlassian.net`, email, standard API token and numeric space ID | Six recently edited current pages in one space. Turn on Page text for plain text excerpts of up to 1,400 characters. |
| [Jira Cloud](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/) | Site origin such as `https://company.atlassian.net`, account email, standard API token and project key | Up to 50 issues from active sprints. Carryover means the issue also belonged to a closed sprint. Blockers use Blocker priority or an unresolved inward “is blocked by” link. |
| [Google Meet](https://developers.google.com/workspace/meet/api/reference/rest/v2/conferenceRecords.transcripts.entries/list) | Enable Meet REST API and approve `meetings.space.readonly` | Five recent conference records, up to five generated transcripts per meeting and the first 100 entries each. Text excerpts are limited to roughly 12,000 characters per meeting. Possible action items use English keyword matches, up to ten per transcript. |
| [Gmail](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/list) | Enable Gmail API, enter one label (Inbox by default) and approve `gmail.metadata` | Up to 25 conversations. Subjects and links are included, with optional sender, date and unread status. No bodies or attachments. Expand Gmail in My tasks or Documents to start a follow-up or document. |
| [Google Drive](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/list) | Enable Drive API and approve `drive.metadata.readonly` | Up to 50 recently modified files, excluding folders and trash. Only metadata is read. |
| [Notion](https://developers.notion.com/reference/post-search) | Internal integration secret with read access to selected pages | Up to 50 recently edited shared pages, titles, links and edit dates |
| [Grafana](https://grafana.com/docs/grafana/latest/developer-resources/api-reference/http-api/) | HTTPS Grafana Cloud origin and service account token with alert read access. For self-hosted domains set `WORKSPACE_GRAFANA_URL` to the exact HTTPS origin without a trailing slash before starting the API. | Up to 50 Grafana Alertmanager alerts, state, labels and dashboard or source links |
| [PagerDuty](https://docs.pagerduty.com/developer/api/reference/rest/on-calls/list-on-calls) | Read-only REST API key for the US region | Up to 25 on-call entries and 50 incidents, urgency, priority and resolution time when available |

Gmail, Drive and Meet use the same desktop client file as Calendar with separate consent and refresh credentials. The eight other apps accept credentials directly through the loopback API. Saved secrets live in macOS Keychain. Background imports only read from these services. GitLab and Confluence are read-only. The other eleven integrations support manual actions through Outbox. Keep access limited to the intended workspace. Google sign-in times out after five minutes.

Scheduled Calendar, app and AI syncs request saved credentials from macOS Keychain silently. If macOS requires approval, the API keeps the last synced data. Choose **Sync now** in Integrations to retry interactively. A locally rebuilt API can require fresh approval. The app leaves your Keychain permissions unchanged.

These eleven apps check for updates every 15 minutes while the local API runs. With [background checks on macOS](agents.md#background-checks-on-macos), Slack mentions and Google Meet transcripts selected in an enabled knowledge schedule can also refresh while the API is closed. Sync now also works while paused. The API retains the last successful read when a provider fails. ClickHouse stores options, site and account details, references to Keychain entries, sync state and selected snapshots including any selected message or transcript text. Disconnect removes the local credential and hides results. Earlier versions remain in ClickHouse. Revoke grants separately at the provider.

Expand an app on the chosen page to inspect results. Delivery opens Roadmap for Jira. Task and document buttons create drafts for review, with no automatic changes to personal records. Example mode disables external reads and setup. The eleven apps share `GET /api/v1/workspaces/personal/integrations/apps`, per-page `/feeds/{page}`, and `PUT`, `PATCH`, `DELETE` or `POST /runs` under each app ID. Commands use the current ETag and connection version. With local ClickHouse running, `cargo test --manifest-path backend/Cargo.toml apps_lifecycle -- --ignored --nocapture` measures the REST handlers using isolated storage and synthetic providers.

## Access grants

In the personal EM workspace, open an onboarding plan and expand **Access setup**, or open **People → Team → a person → Access**. Choose a system, its owner and its integration. Each grant targets one existing provider account. You can set the integration, destination and level on an onboarding template. Link the individual account in the system row.

| Integration | Destination and identity | Grant |
| --- | --- | --- |
| [GitHub](https://docs.github.com/en/rest/teams/members) | Organization/team slug and username | Team member. GitHub may email an organization invitation. Use the identity provider for synchronized teams. |
| [GitLab.com](https://docs.gitlab.com/api/project_members/) | Numeric project and user IDs | Guest, Reporter or Developer. Span checks effective membership, including inherited roles. |
| [Slack](https://docs.slack.dev/reference/methods/conversations.invite/) | Channel ID and Slack member ID | Channel membership for an existing workspace user. The token holder must be in that channel. |

**Set up a dedicated credential.** In macOS Keychain Access, add a password in the login keychain. The item name is `local.workspace-em.google-calendar`, the shared service name used by Span's vault. Set the account to exactly one of the following names and put the corresponding token in the password field. Keep credentials out of person records and notes.

- `span-access-github` uses a token for the intended organization with Members write permission.
- `span-access-gitlab` uses an API token authorized to manage membership on the selected project.
- `span-access-slack` uses a token authorized to [list channel members](https://docs.slack.dev/reference/methods/conversations.members/) and invite them. For public channels use `channels:read` and `channels:write.invites`. For private channels use `groups:read` and `groups:write.invites`.

**Check and approve.** Choose **Save access**. The onboarding row stays open. In Team, reopen the system. Select **Check membership**. Confirm the recipient and destination, then choose **Approve and grant** within five minutes of an absent result. This is a local operator action. The owner field tracks responsibility and does not authenticate the approver. Saving a template or accepting an offer does not issue a grant. The API checks membership again before sending. A different existing role requires review. Pending invitations stay Requested. After a confirmed grant, the employee should test access before you mark it Verified.

The worker saves the last 100 check and grant results per person in a separate ClickHouse stream. Keep the drawer open to copy the result into the profile. If the drawer closes early or a request times out, reopen the system and check membership again. Span never retries a grant automatically. Saving a record does not revoke permissions. To disable future requests, remove the dedicated password and revoke the token at the provider.

The personal EM API exposes `GET` and `POST /api/v1/workspaces/personal/integrations/access/{personId}`. A request must include the current workspace ETag, the access history version, the saved recipient and the exact system details. External calls are disabled in example and isolated test workspaces.

## Access removal

The offboarding letter is the only email on a saved departure plan. It omits system details. Review Gmail delivery on the plan or in Outbox. Access removal does not send email to IT or system owners.

During offboarding open **Team → Access**, choose a system and click **Check membership**. Span checks the linked account, destination and level. If membership exists, review the account and choose **Approve and remove** within five minutes. Approval is a local operator action scoped to one membership. The owner field is for tracking responsibility. Removal runs immediately, even before the last working day. There is no bulk approval.

Span rechecks membership before removal, then checks again afterward. An absent membership can be recorded as **No access** without a write. A failed check, a different role or an unconfirmed removal stays open for review. If an invitation is pending, cancel it at the provider and check again. After interruption, reopen the drawer and record a recent confirmation or run another check.

- [GitHub team membership](https://docs.github.com/en/rest/teams/members) removes the linked team membership only. Use an organization owner or team administrator. Synchronized teams require action in the identity provider.
- [GitLab.com project membership](https://docs.gitlab.com/api/project_members/) targets a direct project membership. Span skips subresources, leaves assignments intact and checks effective membership again, including inherited access.
- [Slack channel membership](https://docs.slack.dev/reference/methods/conversations.kick/) requires permission to remove members as well as list them. For public channels use the appropriate bot or user scope, `channels:manage` or `channels:write`. Private channels require `groups:write`.

The same personal EM endpoint accepts `ReviewRemoval` and `Revoke`. Example workspaces do not contact providers. Stored history contains the account identifiers, destination, action, result and time.

## GitHub

Install [GitHub CLI](https://cli.github.com/) on the machine running the API and make sure `gh` is on the API’s PATH.

- For IC, run `GH_CONFIG_DIR="$HOME/.config/span-ic/gh" gh auth login --hostname github.com`. Span uses this profile for IC reads and publishing and ignores inherited `GH_TOKEN` and `GITHUB_TOKEN` values for IC.
- For EM, keep your usual login or run `gh auth login --hostname github.com`.

Open **Integrations**, choose GitHub and verify the account. Search the 100 most recently pushed repositories available through your affiliations or paste an exact `owner/repository` name or GitHub URL. Select 1–10 repositories, choose the data and destinations, then click **Connect GitHub**. Nothing is preselected for sync. The first successful read activates the connection.

**Flow intelligence** is optional for either role. Select **Insights** as its destination. Each sync reads the 50 most recently updated open PRs and 50 most recently updated merges per repository. Span keeps the latest open sample and up to 250 observed merges per repository for 180 days in the current snapshot. It saves PR numbers, titles, merge commit IDs, status flags, change-request counts and timing summaries. The connector reads reviewer identities to exclude the author and bots. Flow does not retain reviewer identities or review text. The separate People setting controls contribution history.

Flow uses the first 40 relevant timeline events per PR. Missing requests have no pickup duration. Draft transitions and canceled requests reset pending time. A truncated timeline cannot provide final approval, rework rate or a live wait duration. Multiple requests are measured at PR level. See [Flow intelligence](workspace.md#flow-intelligence) for task and production links.

For the EM workspace, **Contribution history for People** is off by default. Enabling it adds GitHub user IDs, logins, PR numbers, titles, merge dates and submitted review dates to the local snapshot. Each sync samples the 50 most recently updated merged PRs per repository and up to 30 reviews per PR. The current view keeps up to 250 observed human-authored merges per repository from the past 180 days. The first sync can miss older work. Repeat reviews from one account count once per PR per period, on review dates, excluding self-reviews, bot accounts and reviews outside the PR lifetime.

Link accounts manually under **Team → member → Insights**. Each GitHub user ID can belong to one team member. Disabling history or disconnecting removes it from the current view. Earlier sync log entries, member links and references already saved in notes remain. Unlink an account on its member profile. [Try the example](http://localhost:5186/?example&role=em#/team/maya?tab=insights) with synthetic contributions.

The background pull request importer uses read-only queries through [gh api](https://cli.github.com/manual/gh_api) with the same GitHub user ID on each fetch. GitHub CLI manages credentials. Discovery stays in process memory. ClickHouse keeps the connected account login and ID, selection, snapshot timestamps, PR counts, selected timing samples and details of outstanding requests (number, title, opened time and request count). Disconnect hides the data and stops syncing. Earlier snapshots remain in the sync log and the CLI stays signed in. Example mode cannot connect.

[Delivery → Projects](http://localhost:5186/#/projects) and [Insights → Overview](http://localhost:5186/#/insights) show the last complete snapshot. Sync checks about every 15 minutes while the API runs. You can edit, pause, resume or sync manually even while paused. Each repository contributes up to 50 recently updated open PRs and 50 recently updated merged PRs, depending on the selected fields. The queue includes non-draft PRs with outstanding review requests for anyone. Timing medians pool merged PRs across the selection, measured from creation to merge or to the first review from another GitHub User before merge, scanning up to 30 submitted reviews per PR. PRs without a qualifying review are excluded from the review median. These summary samples are independent of the Insights date range. Flow intelligence uses the selected date range for merges.

With ClickHouse running, `WORKSPACE_GITHUB_SMOKE=1 cargo test --manifest-path backend/Cargo.toml live_public_read -- --ignored` checks a live public repository and reloads the snapshot from an isolated test database.

## Google Calendar

Open **Integrations** in the workspace you want to connect. The Rust service on macOS reads a Google Desktop OAuth client from `~/Library/Application Support/Workspace-EM/google-calendar.json`. Enable Calendar API and register your Google account as a test user in your Google Cloud project. Keep the file private and outside the repository. Google test-mode refresh tokens normally [expire after seven days](https://developers.google.com/identity/protocols/oauth2#expiration).

Connect, grant the two read-only permissions, then select calendars and choose Save and sync. Calendar list access is used for discovery. Only selected calendars supply events. Example mode cannot connect. The API keeps the refresh credential in macOS Keychain. A separate ClickHouse sync log stores calendar metadata, checkpoints, event IDs, titles, times, availability, organizer, guest names and email addresses, RSVP status, location, description, video links, original Google event links and recurring series information. The log retains older versions when calendars are deselected or disconnected. Disconnect removes the local refresh credential and hides events. To revoke the provider grant too, use [Google Account connections](https://myaccount.google.com/connections).

Open [Calendar](http://localhost:5186/#/calendar) to switch between Today, Week, Month, Agenda and Focus time. Agenda can search by title, guest, organizer and location. Busy events reserve time on Home and Calendar. Free events and invitations you declined leave time available. Open an event to see its details, join a video meeting or open the original invitation. Try the [event panel sample](http://localhost:5186/components.html#event-details) without touching personal data.

Preparation, private notes and project links stay in Span. For an imported event, Save changes creates or updates a linked document. Adding an action item saves any pending edits first and creates a linked task. For a local meeting, the notes live on the meeting itself. Google refreshes never overwrite these records. The calendar and occurrence IDs keep the same document linked after a reschedule. Each occurrence gets its own notes. Documents and tasks remain accessible after the event is canceled or leaves the sync window. History shows earlier occurrences of the same series within the available range, or earlier local one-on-ones with the same person.

Sync uses a rolling window of 90 days before and after the current time. It checks every five minutes while the API runs, rebuilds daily and restarts an expired cursor with a fresh snapshot. A mapper upgrade triggers a fresh snapshot for the added fields. One complete calendar and its cursor are committed together. If a page fails, the next attempt starts from the previous successful sync. The dashboard keeps showing the last saved copy.

Run `node tests/calendar-api.mjs` and then `node tests/event-persistence.mjs` after building the release binary with local ClickHouse running and port 5188 available. They check read latency, rejected commands and recovery of linked notes and tasks after restart using temporary databases. Rust tests cover accepted sync batches, pagination, replay, rescheduling, cancellations and recovery using synthetic calendars.

## Publishing from Span

Open **Integrations → Outbox** and choose a saved task, local meeting, document, deployment or incident. You can also select **Publish** in the record. Review the preview before confirming. Nothing is sent automatically when you edit or delete a record. Pausing or disconnecting an integration disables new publications. Example mode has no Outbox.

- For a task, select a connected GitHub repository or enter a Linear team key such as ENG. The signed-in GitHub account or Linear API key must be allowed to write issues. Only the title is included unless you check **Include task description**. Leaving this unchecked preserves an existing external description.
- For Slack, enter the channel ID from channel details. Posts use your user token with `chat:write` and `channels:read` or `groups:read` for private channels. Updating the linked message also requires `channels:history` or `groups:history`. Span verifies channel membership and excludes direct messages. The complete post is replaced on update. Sending the title alone removes any previous description from the post. The limit is 3,000 characters.
- For Jira Cloud, review the site and project from the active connection. The project must support the standard Task type and your account needs permission to create and edit issues. Span converts the optional description to Atlassian document format. A new task does not automatically join a sprint.
- For Google Meet, open a saved meeting and choose **Create Meet link**. Select the account that should own the restricted space and authorize `meetings.space.created` separately. Span stores the link with the delivery. Reopen it from Outbox to copy or join. Rescheduling reuses the link. This sends no meeting content, invites nobody and leaves Calendar unchanged.
- For a meeting, select the primary Google Calendar in your connection first. Publishing requires separate Google approval each time for calendar discovery and events on owned calendars. Span discards the write token after use. It creates one private event with the title and time. It excludes notes and guests. Updates skip cancelled events, events with guests and recurring events.
- For Gmail, choose a task or document, then enter one recipient. **Save Gmail draft** uses [draft creation](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.drafts/create) and requests `gmail.compose`. To [send a new message](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send), select **Send email**, include the text, check the recipient and select **Authorize & send**. This requests `gmail.send` and `gmail.metadata`. Use the connected account each time. The title becomes the subject. The plain text body is limited to 16 KB. Sending from Outbox leaves existing drafts untouched. To edit and send a saved draft, open Gmail Drafts. The delivery history includes the sender and recipient addresses.
- For Google Drive, choose a document and approve `drive.file` separately to save a Markdown file in My Drive. The account selected during this step owns the file. Updating a linked file requires the same Drive account. Existing sharing permissions stay as they are.
- For Notion, enter a parent page ID or paste its Notion link. Share the parent with the integration and give it read, insert and update capabilities. Span creates a child page with a plain text paragraph. Updates leave other blocks alone.
- Document text is opt-in. With text unchecked, a new file or page starts empty and an update only changes the title. Documents categorized as meeting notes are excluded. Outbox accepts up to 16 KB of optional text.
- For Grafana, enter the dashboard UID on the connected site. The service account needs dashboard read and annotation read, create and write permissions. A deployment or incident creates a dashboard annotation at its recorded time.
- For PagerDuty, use a personal REST key with incident write permission. Enter the existing incident ID from PagerDuty. Publishing adds a note with the title, event time and any selected details. Subsequent sends update that note. It never creates, acknowledges, resolves or escalates an incident. Updating an annotation or note with details unchecked removes its previous details.
- For providers that support updates, publishing to the same destination updates the linked item. Gmail always creates a new draft or message when you publish changed content. Span checks the remote version or content first. The remote item can still change between the check and the update. Calendar also checks the ETag during the write. Review conflicts at the provider before replacing selected fields. If delivery is uncertain, verify it externally. The queue blocks resending to that destination to avoid duplicates.

The map shows outbound activity from right to left. Outbox shows active jobs and the latest 100 results. ClickHouse keeps versioned delivery metadata, including destination names, record and provider IDs, links, status, field fingerprints and timestamps. It retains that history after disconnect. The queue does not copy descriptions or write credentials into its log.

Use `GET /api/v1/workspaces/ic/outbound` for IC history or `GET /api/v1/workspaces/personal/outbound` for EM history, append `/{recordId}` for preview and use `POST` on that record with the current ETag in `If-Match`, the queue version, provider, target, preview and overwrite flag. For Gmail, use `draft:sender:recipient` or `send:sender:recipient` with lowercase email addresses as the target. Sending also requires `confirmSend` to match the recipient. A 202 means queued. Check the job for the final outcome. Run `cargo test --manifest-path backend/Cargo.toml outbound -- --include-ignored --nocapture` with local ClickHouse for synthetic delivery tests and handler timings.
