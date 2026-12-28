[← Span](../README.md)

# Using Span

Choose **Individual contributor** or **Engineering manager** when you [open Span](http://localhost:5186/). Use the role label in the sidebar to switch. Each role has a separate [example workspace](http://localhost:5186/?example) where you can practice without changing your personal records.

The first time you open an empty EM or IC workspace, choose an app under **Connect your apps**. Select the account, data and destinations you want to use. Once an app connects, add another or select **Continue to Home**. **Skip for now** takes you straight to Home and is remembered separately for each role in this browser. You can always open **Integrations** in the sidebar to connect more apps. Existing records or connections also take you straight to Home.

In [IC Home](http://localhost:5186/?role=ic#/home), click **Connect apps** to manage your accounts and sync destinations. You can also create tasks directly. Home includes every open task in this workspace. **Draft standup** opens an editable document with recent completions, current work and linked risks. Nothing is published automatically.

[Search](#search) · [Working with records](#working-with-records) · [Hiring](#hiring) · [People intelligence](#people-intelligence) · [Flow intelligence](#flow-intelligence) · [Delivery predictability](#delivery-predictability) · [Engineering investment](#engineering-investment) · [Benchmarking](#benchmarking) · [Roadmap alignment](#roadmap-alignment) · [Local data](#local-data)

## Search

Press **/** or click the magnifier next to New task to [search the workspace](http://localhost:5186/?example&role=em#/search). Search checks saved records in the current workspace, including titles, descriptions, comments, labels and linked names. Hiring records stay in Hiring. Use quotes for a phrase or enter a task identifier with or without hyphens. Try `taskreview` in the EM example.

The Rust API starts Meilisearch on the first query and updates a separate index for each workspace from the saved ClickHouse revision. Keyword search supports prefixes and typos. Quoted phrases must occur in one field or comment. Only matching IDs and scores return to the browser. While indexing or if the service is unavailable, Span can show keyword matches from the loaded records using MiniSearch. Attachments are excluded.

Turn on **Include related results** for matches by meaning. The first search prepares local vectors with Ollama and `all-minilm:22m`. Span uses up to 1,000 characters per record for the vector, starting with the title. Keyword search still checks the indexed text. Quoted searches stay literal. Try `credit transaction failure` in the EM example. Normal API shutdown discards the indexes.

Narrow results to Tasks, Projects or Documents. Type **@** or use **Filter** to choose a person, project, status or label. For example, try `review @ma` and choose Maya Chen. Use the arrow keys to focus a result, Space to preview it or Enter to open its page. Escape clears the search text when the field has focus. Recent searches and opened records last until you reload or switch workspaces.

Press **O** then **I** to find a task by title or ID. Use **Command-F** or **Ctrl-F** in Inbox, My tasks, Projects and other views with the shared list toolbar to focus their local search.

## Working with records

Open the [command menu](http://localhost:5186/components.html#commands) with Command-K or Ctrl-K to search titles and notes, navigate to a page or create a record. Use the arrow keys to move, Enter to choose and Escape to close. In Span, press C for a new task, N then P for a project, N then D for a document, or G then P to open Projects.

Open a record with a click or Enter. Press Space on a focused row to preview it, then Enter to open it or Space to close it. Escape closes the current editor, menu or preview first. On the detail page, Escape or the back arrow returns to the originating list, preserving its layout, filters, focus and scroll position while the page remains mounted.

Right-click or press Shift+F10 for row actions. Shift-click two rows to select a range. Use Cmd-click or Ctrl-click to toggle individual rows. Selected records can be pinned together. Status changes are available when all selected records have workflows. Bulk actions save sequentially and report partial failures.

Edit the title or description directly. Changes save on blur or after 450 ms of inactivity. Use the panel icon to show properties on a narrow screen. Send a local comment with Cmd+Enter or Ctrl+Enter. A failed save keeps the draft in memory for retry or discard. Finish unsaved edits before reloading.

## Hiring

In the engineering manager workspace, open **People → [Hiring](http://localhost:5186/?example&role=em#/hiring)**. If an older example is empty, choose **Load example pipeline**. The main views are **Pipeline**, **Candidates** and **Interviews**. Use **More** for **Open positions**, **Overview** and **Insights**. On narrow screens, the current view opens the full menu.

- Create a position with headcount and comma-separated skills. **Source** compares those skills with unassigned candidates and opens editable people searches on LinkedIn and GitHub. Open a search to send its terms to that site. New candidates use **CV** as their source. Attach one PDF or enter an HTTPS link to the CV. LinkedIn and GitHub links are optional. Leave the position blank for the talent pool.
- In **Add candidate**, **Fill from CV** opens automatically. Choose an unlocked PDF up to 5 MB and 30 pages. Saving the candidate stores the original PDF with the record. To use a CV link instead, you can paste text or choose a DOCX or TXT file up to 8 MB to fill the profile. Review the text before sending it to the selected agent and its provider. The agent can fill empty name, email, skills, LinkedIn and GitHub fields. Check the suggestions and save. Span does not store a separate copy of the extracted text. This step is separate from CV screening.
- In **Candidates**, select a name to open the hiring journey or **Open CV** to read the PDF, change pages and zoom. Existing links open in a new tab. Expand **CV** above the journey to see one full PDF page. Use the arrows to turn pages and the zoom controls to inspect details. Select the percentage to fit the page again. Collapse **CV** to give the journey more space. **Open CV** remains available while collapsed. Older candidates without a CV have an **Add CV** shortcut. **Hiring journey** follows the position’s round order from sourcing through offer. Only the current stage opens by default. Select any stage to expand it, or use **Expand all stages**. Repeat visits share one stage. A checkmark on a past CV screening means every finding has a review for the current position requirements. Closed applications end with the decision and omit unused stages.
- In [**Pipeline**](http://localhost:5186/?example&role=em#/hiring?view=pipeline), the board shows candidates by current stage. Dragging between active columns saves the move immediately. Use the card arrow to review a move before saving. **By round** shows interview stages and **Closed** shows outcomes.
- Hover over or focus the layers icon in the **CV screening** header to see the number of rules. **All positions** counts rules across positions. Click the icon to open the right sidebar. Choose a position, then expand a rule to edit its name, required or preferred priority, and evidence instructions. **Test rules** checks terms and aliases against sample or pasted text locally. **Save rules** applies changes to future checks.
- Hover over or focus the layers icon in **Interviews** to see the active round count. When positions differ, the tooltip shows the range. Click to choose a position, expand rounds, edit interviewers, duration and focus, or reorder, skip and restore rounds. Keep at least one round active. **Save rounds** updates future scheduling and moves. Existing bookings stay in place. **By round** keeps skipped stages visible for candidates already there and opens the same sidebar from each settings icon.
- Choose **Manual** to start each check yourself or **Auto AI** to review new CVs automatically for open positions. Previously automated local checks now default to **Manual**. Auto AI starts when someone selects **Use attached CV**, chooses a file or pastes a CV into **CV screening**. Span does not fetch CV URLs or watch external inboxes. Use a text PDF (up to 30 pages), DOCX or TXT up to 8 MB. Scans need pasted text.
- Local checks match names and aliases. **Auto AI** shares the CV text, position rules and job description with the selected agent and provider on each intake. Manual AI review waits for **Send**. AI requests have a combined 12,000-character limit. Review the excerpts and questions, add notes, then save the candidate. The record keeps the findings and reviewer inputs. Screening does not save another file or the full extracted text. Only a person changes the hiring stage.
- In **CV screening**, the summary separates CV mentions and missing evidence from strengths you confirm. **AI summary** uses the agent’s verified excerpts. Local checks show **CV summary**. Expand a rule to see the excerpt, suggested interview question and reviewer note. Use its outlined pill to record whether the CV confirms the rule. **Yes** confirms it, **No** flags it for follow-up and **Pending** leaves it undecided. Missing evidence never decides a rule automatically. **Save changes** keeps the review without moving the candidate. For sourced candidates and those in CV screening, **Advance to interview** saves the review and moves them to the first active round. Schedule the meeting separately. **Reject** requires a reason and confirmation. Refresh outdated reviews before using these actions.
- Use **Add contact note** in **Hiring journey** to record a conversation. Notes appear under the stage active on their date. When stages share a date, the latest move wins. Select **Edit** on a note to change its date or text, or to remove it. Save changes in the drawer. Select the next action on a candidate card or in **Candidates** to update the next step, follow-up date and private notes. Due follow-ups and missing feedback appear on the Hiring overview. Span doesn’t send messages or calendar invitations.
- On the board, click a candidate’s name or interview row in **Interviews** or **By round**. The sidebar shows reviewed rounds, scorecards, missing feedback, upcoming interviews and a split when recommendations differ. Expand a round to see each interviewer’s feedback and outlined recommendation. Select **Compare scores** to compare ratings by criterion. The largest difference with written observations opens first. Select a criterion to see the evidence or a recommendation to open the full scorecard.
- Use **Schedule another interview** to add a session to a round. Once all scorecards are in, find it under the round’s **…** menu. After the scheduled end, add a score, recommendation and feedback. Use **Add criterion** to rate a skill from 1 to 5 and optionally record an observation. Use the same criterion name across scorecards to align ratings. Missing ratings stay unscored. Strengths and concerns are optional. Cancel skipped interviews so they don’t count toward workload.
- **Save changes** keeps the current stage. **Advance** saves feedback and moves the candidate to the next enabled round or **Offer**. **Reject** requires a reason and confirmation. Cancel upcoming interviews before closing an application.
- Use the arrow on a board card to choose a stage and effective date. After moving a candidate to **Offer**, select **Review offer**. Choose **Add offer details** to enter compensation, a proposed start date and a response deadline. **Save changes** keeps the draft. Share the offer separately, then choose **Mark as sent** and save. This records the date without sending an email.
- Use **Add response** to log the candidate’s reply. **Edit offer** creates a new draft and preserves the previous terms in **Negotiation history**. Select **Done** to keep working in the drawer, then **Save changes**. Mark the revision as sent before recording a decision.
- Choose **Offer accepted** and confirm **Hire and add to Team** to fill one seat, create a Team profile with the candidate’s name and role, and start onboarding with the agreed start date if provided. Compensation and replies stay in Hiring. The **Hired** entry links to Team and onboarding. **Offer declined** requires a reason and closes the application. Earlier offers without recorded terms can still be accepted or declined.
- In [**Insights**](http://localhost:5186/?example&role=em#/hiring?view=insights), select a Sankey ribbon, count or source to see its candidates. The chart shows progress through the last active stage. The funnel counts all recorded visits, including saved CV checks. Open the candidate sidebar to see stage changes, dates and time in each stage. Offer acceptance counts only accepted and declined offers.

Hiring records stay out of general search, Inbox, reports and the workspace agent’s automatic context. They share the local EM database with other records. Anyone with access to the EM workspace can open Hiring.

## Onboarding

Open **People → [Onboarding](http://localhost:5186/?example&role=em#/onboarding)**. Accepting an offer creates the Team profile and its onboarding plan in one save. Use **View onboarding** from a hired candidate or **Start onboarding** for an existing Team member.

- Hover over the layers icon for a stage’s task count. Click it to edit the position’s checklist for future hires. Each task can have a Team owner and a deadline in days relative to the start date. Negative offsets are before the start.
- Open a card to see the **Onboarding journey** in the right sidebar. Only the current stage opens by default. Expand another stage to review its tasks, owners and due dates, or choose **Expand all stages** to see the full plan.
- Set the start date and edit the current stage’s checklist. **Save progress** keeps partial work. Once the checklist is complete, use the same button to move to the next stage. Equipment tasks are reminders for people to carry out.
- Expand **Access setup** in the sidebar and select a system. Choose **Save access** to save that system and keep the plan open. You can switch rows without losing drafts. Save or discard those drafts before advancing. To add a missing system, choose **Add system**, enter its name and choose **Save system**. The new row opens with **Pending** status. Saving the row does not grant access. Expand an existing system to edit its name, owner, integration or level. Changes to verified access require a new check. New hires start with Work email, Slack, GitHub and Issue tracker unless the position specifies other systems. Each system has an owner, access level, status and a verification note. Never enter passwords or tokens.
- Record **Granted** when permissions are in place. After the employee tests them, mark **Verified**. If access is unnecessary, choose **Not required** and record an owner and reason. Only these two outcomes clear the First day check. Span records the date. Choose [a membership integration](integrations.md#access-grants) to check or grant access with approval. Later access changes stay on the profile and do not restart onboarding.
- The stages are Preboarding, Access setup, First day, First week, First 30 days and Probation review. The sample schedule sets the review on day 60. Adjust the deadlines for your company.
- In Probation review, choose **Confirm** to finish onboarding or **Extend** to reopen the review checklist for a later date. **Active employees** lists confirmed hires and links to their Team profiles.

Choose **Scan status** on either board to [check both journeys in Span Agent](agents.md#span-agent). Select a name in the results to open that person’s plan.

In either journey, drag a task by its grip or focus the grip and press ↑ or ↓ to move it within its stage. On an active plan, moving existing tasks saves their order immediately. Other edits stay in the drawer. For new plans, position templates and checklists with added or removed tasks, save the form to keep the new order. The inventory check and departure confirmation stay in place.

In **Access setup** or **Access removal**, drag the grip beside a system to change its position, or focus the grip and press ↑ or ↓. Each move saves immediately and updates the order in Team. Reordering keeps drafts, recorded reviews and inventory confirmation intact.

In either journey, use **Remove system → Remove from list** to correct the person’s system list. The change also appears in Team. It leaves provider permissions and pending invitations in place. To end access, use the removal steps below.

## Offboarding

In the EM workspace, choose **People → [Offboarding](http://localhost:5186/?example&role=em#/offboarding) → Start offboarding** or open **Team → a person → Access → Start offboarding**. Choose the last working day and the person responsible. Starting a plan pauses onboarding and blocks new grants. No permission changes run on a schedule.

Open a card to see the **Offboarding journey** in the right sidebar. Only the current stage opens by default. You can expand any stage or use **Expand all stages**. As you finish checks, the next stage opens automatically. Choose **Save progress** to keep your changes. Completed plans open with all stages collapsed.

Open a saved plan and choose **Offboarding letter** to confirm the last working day, handover and equipment return with the employee. Enter their address, review the letter and choose **Authorize & send** with Gmail. Without Gmail, **Open mail app** opens a draft and Span cannot track it. Access removal runs separately without sending email.

1. **Handover** tracks ownership transfers and documentation. Reassign work separately and mark each check when finished.
2. **Access removal** lists every system in the sidebar. Check outstanding invitations. Use **Add system** and **Save system** to include a missing system. Expand an unreviewed system and choose **Edit system** to correct it. Changing the list reopens the inventory check and keeps previous verifications. Reviewed systems and completed plans are read-only. For a linked account, use [Check membership and Approve and remove](integrations.md#access-removal). For a manual system, remove access and cancel invitations at the provider, then choose **Removed** or **No access**, add a note and choose **Record verification**. Each result saves immediately. Use **Save progress** for the other checklist changes.
3. **Final review** covers equipment, keys and exit paperwork. Confirm the departure on or after the last working day when all checks are complete. The profile leaves the Team directory. In **Completed**, open the plan and expand **Access removal** to read each system’s verification note and date.

You can cancel before recording the first removal outcome. Cancelling does not restore permissions. The board records task completion and does not transfer projects, disable identity accounts or remove organization-wide access.

## People intelligence

Open [Team](http://localhost:5186/?example&role=em#/team) and select **People intelligence**. The flow traces each completed task with a recorded completion date and a single identifiable assignee through its project, investment category and delivery timing. It excludes personal conversations, growth records and their follow-ups. Select a node or ribbon to inspect tasks. **By project** shows every project, contributor and task count, including projects grouped together in the flow. On small screens, switch between adjacent stages.

After enabling contribution history in GitHub settings, open a [member’s Insights](http://localhost:5186/?example&role=em#/team/maya?tab=insights) and choose their GitHub account. The authorship chart plots observed merged PRs against distinct PRs reviewed. Select a point to open the PRs. Members with the same counts share a point and members without observations are omitted. Team shows review connections between linked accounts and a heatmap of observed merges, including contributions from unmapped authors. Service names appear when their repository URLs match. A concentration of authorship can be a reason to ask about backup coverage. It cannot establish expertise or performance.

Choose 7, 30 or 90 local days to compare activity with the preceding period of equal length. The activity chart shows daily counts for 7 and 30 days, and five-day counts for 90 days. Its dashed line is the prior period average per bar. Select a bar or open a count to inspect the evidence. Incident follow-ups are assigned tasks or commitments linked to an incident. They do not identify the incident resolver. Current work, goals and responsibilities are separate from historical counts.

Use **Prepare 1:1** and **Suggest topics** to select possible talking points locally. Adjust the selection and choose **Local outline** or **Draft with AI**. The latter sends up to 12 selected titles (first 240 characters), labels and dates to the chosen agent. Review every suggestion before adding topics to the next agenda or scheduling a new meeting. Existing agenda items and notes are preserved.

For recognition, growth goals and performance reviews, select each source yourself. Span opens the normal editor for final changes and saving. Review notes include the selected references and leave evaluation fields blank. No ratings are assigned by this feature.

## Flow intelligence

Open [Insights](http://localhost:5186/?example&role=em#/insights) and find **Flow intelligence**. The example workspace uses synthetic timelines. In a personal workspace, **Work** uses local records immediately. For PR timelines, enable **Flow intelligence** and **Insights** in [GitHub settings](integrations.md#github).

To follow one change from a task to production, add a task label such as `acme/api#42`. Set the service repository to `https://github.com/acme/api`. On the production deployment, enter `#42`, `acme/api#42` or the merge commit as the revision. Span accepts a hexadecimal prefix of at least seven characters if it identifies a single sampled PR. It uses the first successful Production deployment at or after merge. An unlinked release stays unknown. Project and owner filters include PRs only through matching task labels.

- **Cycle time** uses the local merge date and compares medians with the preceding period of equal length. Pickup runs from a recorded request to the first submitted non-author human review. Review runs from there to the first approval after the last change request. The remaining stages cover approval to merge and merge to production. Task lead time starts when Span first saw a single linked task, provided that happened by PR creation. A later release can complete an earlier merge timeline. Each card shows its own sample count. The stacked bars average only complete timelines, grouped by merge date. Select a bar or card to inspect the PRs, tasks, timestamps and deployments.
- **Reviews** groups pickup by request weekday and repository or service team. Repositories without one clear team appear under Unmapped. The change-request rate uses reviewed PRs with complete sampled histories. A change request signals possible rework. It cannot tell us how many hours the rework took.
- **Work** shows tasks currently In Progress, how long they have been there and how long Span has known about them. Select a dot or count for the recorded transitions. Edits leave age intact. Reopening starts a new interval. Task cycle time spans the first observed In Progress to completion. A task imported after completion may have no measurable cycle. Use a **Blocked** label to flag an open task.
- **Paths** traces each merged PR or open review request once. Select a ribbon or stage to inspect the evidence. Historical ranges omit live queues and open work.

All times include nights and weekends. Missing timestamps show a dash. Span measures elapsed intervals. It cannot tell how much of that time people spent actively working.

**Next Moves** in Insights flags explicitly blocked tasks, work in progress for at least seven days and review requests waiting at least 24 hours. Paused, failed or more than 30-minute-old syncs suppress the live review alert. Other triggers include a median pickup increase of at least 25% and one hour with at least three timed PRs in each period, requested changes on at least 40% of five or more reviewed PRs, or two release delays of at least a day.

**Investigate with AI** sends only aggregate counts, dates and timings after you select an agent and run the investigation. The provider may process them externally. Review its hypothesis and suggested experiment, then choose **Draft follow-up** to edit a task before saving. The separate **Ask agent** action on a Next Move prepares an editable prompt that can contain evidence titles and PR references.

## Delivery predictability

Open **Insights → Delivery predictability** and select a period to inspect the chart. **Deadlines met** groups tasks, decisions and commitments by their latest due date. It divides on-time finishes by the sum of on-time finishes, late finishes and open overdue items. For example, if all eight completed tasks met their deadlines and two more are overdue, the rate is 80%. **On-time finishes** in the scorecard covers only completed work and would show 100%.

Open work due today and completed work missing a completion date appear separately. Neither counts toward the rate. Undated and canceled work is excluded. Both periods use the latest records, so moving a deadline or reopening work can change past results. Select a bar segment or a status to see the original records.

**Next 7 days** includes today and the next six local dates. It flags open work labeled **Blocked** and work due today or tomorrow that remains in Backlog or Planned. Compare the open count with recorded completions over the prior seven full days. Counts treat each item equally and cannot predict its effort. Project and owner filters apply throughout. Historical ranges hide the live outlook.

On manager Home, **Your priorities** includes recommendations for high or critical risks, overdue work and deadlines at risk. Expand a finding or use the chevron beside a task to see its **Suggested action**. When you choose a different action, **Review action**, **Create task** and **Ask agent** use the same selection. **Potential impact** lists linked commitments, tasks and other affected records once each. Select a linked commitment to inspect its priority or use its arrow to open the record. Select a task title to open it. **Show paths** explains how each item connects to the finding.

## Engineering investment

Open [Insights](http://localhost:5186/?example&role=em#/insights) and select a project, owner or date range. **Allocation** compares completed task counts with the preceding period of equal length. Each task has equal weight regardless of hours or cost. A dash means the period has no completed tasks. Span uses the local completion date and falls back to the last update for older tasks without a completion timestamp. Timing stays unknown for those tasks.

Click a share in either period to inspect the tasks. **Flow** traces the selected period from project through category to delivery timing. Select a ribbon or node to see its evidence. Open a task preview to edit its labels. Use one category per task, such as **Feature**, **Bug**, **Technical debt**, **Maintenance** or **Incident**. Missing or conflicting categories appear under **Unclassified**. A direct link to a source incident takes priority. Reports reflect the latest saved labels.

**Next Moves** flags open high or critical risks, overdue work, declining on-time delivery and unclassified tasks. It also flags a rise of at least ten percentage points in the share of bug fixes when at least two tasks were fixes and both periods have completions. Historical views omit live risks and overdue work. Contributor Home shows the first suggestion and any upcoming deadline alert. Portfolio trends stay in Insights for managers.

Next Moves shows three suggestions at first. Choose **Show all** to see the rest. Open a suggestion to inspect its records, **Create task** to review a draft, or **Ask agent** to prepare a question with up to ten record titles and dates. You control when to save or send. Dismissing a recommendation on manager Home hides it for that record. Dismissing a group in Insights hides its recommendations on Home too. You can restore dismissed suggestions, and they return when the evidence changes or you reload the app.

Choose **Classify with AI** in Engineering investment or expand **Classify completed tasks** under Next Moves. The list covers the selected and previous periods. Span skips incident links, existing categories, conflicts and tasks at the label limit. Check the titles and select an agent before running. The agent receives title excerpts of up to 300 characters in batches of 12. Your provider may process those titles externally. Task bodies, notes, assignees and record IDs stay out of the request.

Change any suggested category or choose **Unclassified** to skip a task. **Apply labels** saves the reviewed labels one task at a time and preserves unrelated labels. If a save fails, earlier saves remain in place. Reload to review the remaining work.

**Engineering quality cost** compares the two periods. The task share includes confirmed bug fixes and incident work divided by all completed tasks matching the project and owner filters. With unclassified tasks this is a lower bound. Production metrics cover all services for the dates shown. Remediation releases and rollbacks may overlap. Incident resolution time adds elapsed durations for resolved incidents that began in the period, counting overlapping incidents separately. Open incidents appear separately. These measures cannot establish labor cost or downtime. Select a value to inspect its source records.

### Incident origins

In **Engineering quality cost → Incident origins**, select a production service and the current or previous period. Each path represents one incident by start date. This view covers production across all owners and projects. Select a ribbon to filter the incident list, then expand an incident to see the linked records. **Edit incident** lets you correct its deployment link.

Span follows the incident’s recorded deployment for the same service and environment. With GitHub Flow intelligence enabled for Insights, it matches the deployment revision to a single earlier merge in the service repository. Use a merge commit of at least seven hexadecimal characters, `#123` or `owner/repo#123` as the revision. A task label such as `owner/repo#123` completes the link. A missing or ambiguous match stops the trace. These links show what shipped and cannot establish which code caused an incident.

Fix deployments and follow-up tasks appear separately, including later work linked to the incident. The trace uses saved links and the current GitHub sample. It does not collect or infer AI use on tickets.

## Benchmarking

In [Insights](http://localhost:5186/?example&role=em#/insights), open **Benchmarking** to compare projects or work categories. **All tasks** combines every completed task matching the date, project and owner filters. **Choose groups** narrows the displayed rows while keeping that baseline. For example, compare two projects with the full portfolio by choosing them here and leaving the main project filter clear.

**Sample sizes** shows the counts behind each measure. **Previous period** adds the preceding window of equal length and includes groups active only in that window. Select either value to inspect its tasks. Both periods use current labels and links.

- **Cycle time** uses the median elapsed time from the first recorded In Progress event to completion. **On time** uses only tasks with a deadline and completion date.
- **Repairs** counts bug fixes and incident tasks. **On roadmap** uses roadmap evidence. **Reopened** counts timed tasks that were reopened at least once. Unknowns stay in each denominator. The table shows a dash if every task is unknown for that measure.
- Deeper shading indicates a higher percentage. Check the sample and work mix before interpreting differences. Each task has equal weight. Comparisons are internal and do not estimate complexity or productivity.

## Roadmap alignment

Open **Insights → Roadmap alignment** to see what share of completed tasks supported the roadmap. Every task has equal weight. Unmapped work stays in the denominator. Both periods use the latest saved links and labels, so editing a project can change earlier results.

- **On roadmap** includes tasks with a valid objective link, either directly or through their project. A direct link takes precedence.
- **Off roadmap** requires an explicit task label. Use **On roadmap** or **Off roadmap** in the task preview to override a link. Keep the investment category as a separate label.
- **Unmapped** covers tasks with conflicting roadmap labels or no usable link or override. Canceled objectives and canceled projects cannot establish alignment.

**Trend** shows daily shares for up to two weeks, then groups days into weeks or longer intervals. The dashed line marks the on-roadmap share for the preceding period of equal length. The change is in percentage points. Blank columns have no completions. Select a segment or choose a period and status to inspect the tasks and their classification reasons.

**Projects** ranks projects by the number of aligned tasks. Select a row to see every task in that project or use the pencil and choose **More project properties → Objective** to change the link. **Next Moves** flags a rise of at least ten percentage points in the off-roadmap share when at least two current tasks are explicitly off roadmap and both periods have completions.

**Priorities** connects projects, task priorities and roadmap status. Choose **Urgent + High** or a single priority to compare its on-roadmap share across periods. Both periods use each task’s latest saved priority. **No priority** keeps unset tasks separate from Low. Select a node or band to see the tasks and the reason for each status.

## Local data

Keep this single-user app on loopback. The data directory and generated credential live under `~/Library/Application Support/Workspace-EM/`. EM keeps the original `workspace_em` database, existing connections and legacy links. IC starts with an empty `workspace_ic` database. Each has its own records, sync history and publishing queue. Anyone with access to this local app can switch roles. Personal records use the `changes` table. Example records use `example_changes` and a sample clock. Older browser records can be imported from the same origin into EM only. The app only removes the old key after verifying the saved copy. The optional [ingestion CLI](../server/ingestion/README.md) runs separately.
