# Software factory

Open the [read-only example](http://127.0.0.1:5186/?example&role=ic#/factory) or choose **Extensions → Software factory** in [IC](http://127.0.0.1:5186/?role=ic#/factory) or [EM](http://127.0.0.1:5186/?role=em#/factory). Each role keeps its own repository list, history, parallel run limit and queue. Examples use synthetic records and never start Codex.

Open a stage from Graph or Explorer to continue its chat. Use **Review patch** in Review to inspect changes before approval. Choose **Approve & create PR** to check the GitHub destination. **Push & create PR** publishes the reviewed commit. Delivery shows the PR link in the same conversation. **Approve locally** keeps the result on your machine.

## What Factory reads before work

Before the first agent turn and whenever you resume work from a decision, Span reads Knowledge for the active role. It looks for visible records linked to the ticket, its project and the repository. The briefing can include decisions and short rationales, risks, service dependencies, deployments, incidents and reviewed relationships. It also includes repair counts and up to four earlier locally approved solutions in that repository, with ticket IDs, changed declarations and available commits.

Agents receive the briefing as reference material. They must check it against the current ticket and checkout, cite relevant records and keep the existing approval steps. Codex and its model provider can receive this context. Span saves the counts in **Activity** and excludes the briefing itself from the saved run. Agent responses may cite it.

The lookup has a five-second limit and a 16 KiB budget. If Knowledge is unavailable, the ticket is outside the visible graph or the briefing exceeds the budget, Activity reports that the run continued without it.

### Inspect a task’s sources

Open a stage in Software Factory and choose **View knowledge**, or select **Knowledge** in run details. The panel opens on the briefing for that stage and repair attempt when available. Expand other briefings to compare what was supplied before planning, implementation or delivery. Each briefing shows its time, workspace revision, recipients and sources. Follow a record or reviewed link into Knowledge, or open a prior solution in Factory.

Each agent can report the change, check or recommendation that a source influenced. For example, Coding might report that T002 logs only the duration because a decision excludes search text. The stage label identifies who reported the action. Check the patch and test results to verify it. **No use reported** means the agent supplied no such statement.

Factory stores source fingerprints and short action reports in the role’s local run history. When you open the panel, it checks the original fingerprints against the current visible briefing. If a source changed or became private, its details and related reports stay hidden. Sources outside the current selection are hidden except for still-visible citations to withdrawn lessons in the task history. Runs created before this feature may have only Activity counts.

### What the next task learns

After you approve a change and Delivery succeeds, open **Knowledge → Saved for future tasks**. The lesson links to its ticket, repository and available run evidence. A review draft, failed delivery, cancellation or discard creates no lesson. The source ticket must be visible to Knowledge at completion and when read again.

The Delivery agent can describe one reusable observation from the patch, checks and review. Treat that text as a suggestion to verify against the next checkout. Span separately records the commit, selected check, up to five changed declarations, repair categories and up to six requirement IDs each for linked passing tests and missing links. An empty or rejected observation still leaves the recorded evidence. Local approval does not establish production deployment.

Each role retains the latest 128 lessons across its repositories in the current ClickHouse snapshot. These can outlive the 12 full runs in Factory. A new task gets up to four visible solutions from the same repository. The latest comes first, then matches on the same ticket, project and shared title words. Follow the lesson in the new task’s briefing to inspect the source. Earlier approvals without lessons retain their existing summaries while their runs remain available.

### See who used a lesson

Select a **Factory lesson** in Knowledge. **Lesson history** shows the task that created it and one link per other task whose agent reported an action. Select a task to follow the connection. In Explorer, a task also lists the lessons it created or used.

Each report identifies the stage and any repair attempt. For a retained run, **View briefing** opens Factory at the first reporting stage for that run. A report describes what the agent says it did. Check the patch or tests to confirm the result. Receiving a briefing alone creates no usage link.

Span matches the original source fingerprint within the same repository. Both tasks must still be visible and uncanceled. A changed source title can hide a match. Actions that fail the lesson text checks appear with details withheld. The graph can retain the latest 128 citing runs per lesson even after the full transcripts expire or the lesson leaves the next briefing’s four choices. Reports already lost before this feature cannot be recovered.

### Did a lesson help?

Open **Lesson history** in Knowledge or the consuming task’s **Knowledge** tab in Factory. Delivery compares the earlier agents’ reported actions with the final patch, Testing report, Review report and individual passing tests. It can assess a cited lesson when it remains visible in the Delivery briefing. It cannot grade its own first use of a lesson.

- **Helped** means Delivery linked the action to a benefit demonstrated by a passing test.
- **Didn’t help** means Delivery found that the approach had to be replaced or corrected and identified a passing test of the correction.
- **Unclear** covers missing or inconclusive evidence, patch-only checks, unsupported test output, older unassessed runs and failed runs. A repair or failure alone says nothing about whether a lesson was useful.
- **Pending** means the run is still open.

Span checks the source reference and the cited line in the final Node or npm check log. It recognizes up to 64 named TAP or checkmark passes. **View checks** opens the retained run for inspection. The assessment is an agent interpretation of the evidence. It cannot prove how the task would have gone without the lesson. Only local approval saves an assessment. It has no authority over approvals.

The latest approved use on each visible task contributes one result, even after multiple attempts. A helpful result adds one and an unhelpful result subtracts one. An unclear result contributes zero. The most recent eligible solution keeps the first slot. Factory uses the total to break ties among other equally relevant lessons before comparing recency. Earlier reports and assessment text stay out of new tasks’ briefings.

### How Factory replaces or retires advice

Factory checks the two most recent clear Delivery assessments from different visible tasks in the same repository. It uses each task’s latest approved result. Two **Didn’t help** results in a row withdraw the lesson from future briefings. A **Helped** result breaks the sequence. Failed runs, patch-only checks and unclear results cannot trigger withdrawal.

- **Replaced lesson** links to the newer lesson when Delivery explicitly identified it as a direct correction on the latest task. The correction must have a supporting passing test, an approval and a distinct, safe observation. The new lesson inherits matches on the original task, project and title so relevant work can find it.
- **Retired lesson** stays in the graph for inspection when there is no such correction. Factory leaves it out of new briefings, including the most recent solution slot.

Open the original lesson in Knowledge to see both contributing tasks, their reported actions, Delivery’s reasons and the cited check lines. Follow **Replaced by** to inspect the correction or **Corrects lesson** to return. Earlier task briefings can still show the withdrawn source with its current status.

These decisions come from the retained evidence. They do not edit the original lesson. If a task becomes private, is canceled, or no longer matches the recorded source, Factory recalculates the decision from what remains visible. This can make a previously withdrawn lesson eligible again.

### Compare a correction with the original

In Knowledge, select either version in Graph or Explorer. Under **Replaced by** or **Corrects lesson**, compare the share of tasks each version helped. Follow the link to inspect the other version’s task history, Delivery assessments and checks. If a correction was itself replaced, it has a separate comparison with each neighbor.

Each side uses the full visible history retained for that version, including earlier successes on the original. Each task contributes its latest approved result once per version. The rate is the number of **Helped** results divided by the combined **Helped** and **Didn’t help** results. Unclear and pending tasks appear separately. A dash means there are no clear results yet.

After at least two clear results per version, the panel shows how many percentage points higher or lower the replacement’s rate is, or whether the rates match. The comparison updates with new assessments and changes to task visibility. Different tasks and small samples limit what the comparison can tell you. It does not establish causation.

### When Factory restores the original

Factory automatically rolls back a correction the first time its help rate falls below the original’s, once both versions have clear results from at least two distinct tasks each. It compares the exact fractions before rounding. A tie or insufficient evidence never triggers rollback. The usual retirement rule still applies if neither version helped.

For example, if the original helped one of three tasks and the correction helped neither of its first two tasks, Factory makes the original eligible for relevant briefings again and excludes the correction. Only new results on the restored lesson can trigger another withdrawal. Normal relevance and ranking still apply. Rollback changes future advice only. It leaves earlier briefings, work, commits and approvals intact.

Open **Restored lesson** or **Rolled-back lesson** in Graph or Explorer. Follow **Rolled back replacement** or **Restored original** to see the other version. **Automatic rollback** compares the results at the time of the decision. **Counted toward rollback** identifies the individual assessments. The overall totals can change as the restored lesson gets more use. Factory reconstructs the decision from retained approvals, so removing a supporting task from view or changing a source can change eligibility and the explanation.

## Before running

Start the database, current Rust API and UI as described in the [quick start](../README.md#run-the-full-app). Install Git and the Codex CLI on the API machine and sign in to Codex with ChatGPT. Check that the API process can find both commands. This implementation targets macOS and uses Codex App Server over standard input and output.

Choose only trusted repositories. You can register a local Git checkout with a commit or select a repository in the active GitHub integration. Running a ticket sends its title and description to Codex. Codex can inspect the committed source and send context to its model provider. Keep secrets out of the repository and the ticket.

### Live preview with desktop Codex

On macOS, start ClickHouse as in the quick start. From the repository root, run `npm run build` and `cargo build --release --manifest-path backend/Cargo.toml` to prepare the UI and API. Run `npm run preview:factory` to start an isolated [Factory preview](http://127.0.0.1:49395/?role=ic#/factory). It looks for the Codex CLI bundled with ChatGPT or Codex desktop in `/Applications` and `~/Applications`. If neither is available, startup stops. The model picker uses the signed-in desktop account’s live catalog.

Each launch starts an empty temporary workspace. Stopping the preview deletes that workspace. Messages use your real Codex account. Automated tests still use their own CLI fixtures. The preview and isolated integration tests share port 5188, so run them separately.

## Agent settings and conversations

Open **Agent settings** in the factory toolbar. Select a stage to set its Codex model, add an installed skill, write extra role instructions or change optional tool permissions. A dot beside a stage marks unsaved edits. **Reset** restores the defaults for that stage. **Save changes** saves all edited stages together for future runs. Each new run keeps its own copy of the five profiles, including during repairs. Extra instructions cannot grant permissions.

| Agent | Work and limits |
| --- | --- |
| Intake | Inspects the selected snapshot and drafts a specification or a direct implementation brief. |
| Coding | Works in a dedicated Git worktree on a new local feature branch. Only Coding can run shell commands and edit code. |
| Testing | Plans acceptance tests alongside Coding after spec approval, then interprets checks, records offline UI tests with Playwright and reports concrete defects. Span runs the checks independently and blocks failures. |
| Review | Reads a separate snapshot, checks the patch against its requirements and recommends a decision. |
| Delivery | After human approval, drafts release notes and a PR description. Span verifies the commit and publishes it only with explicit PR approval. |

Opening a dot shows the recorded work for that visit in the regular Agent chat. Expand **View activity** to inspect available commentary, tool results and edits. Earlier runs retain their original summaries. Span stores bounded public activity, with shortened long output and summaries of source reads. It excludes private reasoning and raw App Server events. Keep credentials outside tickets, instructions and source snapshots.

All five stages stream public progress into the open conversation. Coding and Testing can run at the same time, with each update attached to its own turn. Scroll up to pause automatic scrolling. Scroll back to the bottom to follow the reply again.

In **Sessions**, the running task groups **Coding** and **Planning tests**. Open Coding to guide the current turn. The run stays attached to the composer. If the session changes while you type, **Keep draft** lets you review your message under the new status before sending it.

**Run history** shows events for the whole run. **Stop run** asks for confirmation. Each accepted edit records the number of changed files and up to three paths with its reply. **Full patch** shows the cumulative diff. Older conversations only show a per-reply summary when the patch can be attributed to a single edit.

When checks finish, **Open Review** opens the patch and approval controls. If Coding stops, the status above the composer explains whether a patch was saved. **Questions only** means a message can discuss the attempt without restarting it.

### When Review stops

Factory retries a generic startup rejection or an interruption before the worker opens once after 650 ms. For a detected network outage, it waits 2, 4, 8 and 16 seconds, then up to five times at 30-second intervals. These waits use the existing run timeout. You can cancel while it reconnects. Sign-in, rate-limit and permission errors need separate attention. Factory stops if a turn may already have started.

Factory saves completed Testing results in ClickHouse before starting Review and releases the private Coding worktree. If Review stops before a decision, including after an API restart, choose **Retry Review** in the same conversation. Factory restores the checked patch against its original base and reuses the latest successful Testing visit. The reviewer receives the check summary, recorded test counts, available verification results and links to the retained screen recordings.

A retry requires a free slot and an unchanged candidate. A missing required recording needs fresh verification. When the reviewer needs a decision, answer in Coding. A confirmed defect tied to an approved requirement goes back to Coding automatically when change requests are enabled. Each repaired patch must pass fresh checks and an independent Review. The existing three-repair limit and protected files still apply. Delivery always requires separate approval.

### Verification and token use

Intake can resume at Clarify when you select an answer to the only open question. A settled revision can go straight from Specify to Plan. For a task breakdown change, Factory can reuse an agreed plan only when the specification and research are unchanged and no questions remain. Tasks and Analyze still run before task approval.

Autonomous Testing runs up to two independent JavaScript checks at once in separate workspaces after Git and integrity checks pass. Cargo stays serial. Each viewport records dark and light themes concurrently in separate browsers. All four required recordings must pass. An explicit retest starts a fresh verification generation.

If only recording failed, send **Retry recording** as the first line in Testing. Add corrected steps on following lines. Factory rechecks Git and suite integrity, rebuilds the preview and records all four variants. It can reuse completed Node, npm, design and Cargo results from the immediately preceding attempt on the same base, tree and plan. The check log identifies the original generation. Reused commands add no execution time to Metrics. A changed candidate, missing proof, previously reused result or ordinary retest triggers full verification.

Coding limits native command output to 2,048 tokens and requests automatic context compaction at 80,000 tokens. The conversation remains in the same thread. These are context limits, not a cap on total usage.

After a repair, Testing prioritizes the failed command when available, otherwise it uses the repaired files to choose a relevant check. A passing first check still leaves the rest of the required checklist to verify. A recognized suite can cover the design checks when the reporter confirms each included file. A pinned build that runs the local TypeScript check can cover that check. Both entries remain visible for the same candidate and verification generation. Unrecognized scripts and incomplete proof trigger separate checks.

Workers reuse a prepared offline dependency snapshot within one execution, including its automatic repairs. Each worker gets its own writable copy, using copy-on-write where supported. A new execution starts with an empty cache.

**Metrics → Bottlenecks → Verification work** shows check attempts, setup time, total work, checks covered by another command, dependency cache hits, first checks after repairs and Intake steps avoided. Select a row to inspect the contributing sessions. Setup is part of total work. Parallel work can exceed elapsed time. These measurements exclude command output and leave older sessions without measurements uncounted.

Review gets the changed files, patch, approved requirements, test report, applicable check results and recording references. The full logs remain in Testing. Large identical reads within a worker return a reference to the earlier result. A repeat fetches the full content again.

The default token targets per visit are 60,000 for Intake, 120,000 for Coding, 32,000 for Testing and 48,000 for Review. Factory uses measured turn deltas for reminders on tool responses. These targets guide the agent and never waive verification. Delivery prepares its summary from the approved evidence locally.

In Intake, expand a tool in **View activity** to see what happened during that turn.

| Activity | Details |
| --- | --- |
| Ticket and repository search | Counts and up to three matching tickets and three available repositories |
| Committed source | File or directory name, repository, short commit ID, number of lines or entries read and whether the read was partial |
| Session lookup | The stage, draft version and review status at the time of the lookup, or up to three recent sessions |
| Specification draft | Ticket, repository, initial queue position if applicable and the files created |
| Specification revision | Original and revised versions and which documents changed |
| Task breakdown | Source draft, resulting revision, files and number of tasks prepared for review |
| Coding and Testing | Approved version and selected check when the request succeeds |

The chat saves these summaries alongside completed replies and public commentary. It uses the matching worker revision to show files and task counts after reload. The archive omits raw tool inputs and output, file contents and approval controls. Older chats can show linked draft results, but missing search results and inspection details cannot be recovered.

### Continue a conversation

The **Intake** dot and the conversation in **Sessions** open the original Codex chat. A draft or a prepared checklist stays in Intake until you approve execution. Questions and task review appear alongside the original messages. Use the same message box to discuss the draft or ask for changes. You can discuss the ticket and ask follow-up questions while a separate planning worker inspects the checkout and writes the documents. The chat uses the model selected in Agent. The worker uses the Intake profile. Start a new chat for a separate feature.

Each later dot has its own saved Codex thread. Open the dot and send a text message in Agent. The composer uses the stage’s configured Codex profile. It accepts quoted text and keeps drafts separate for each visit. Use a separate chat for file attachments or a different provider.

- During a live turn, send a correction or additional context. Span waits for Codex to connect, then directs the message to that exact turn. You can keep typing while the agent connects.
- After a turn, ask about the work in that same thread. The agent can explain its findings without advancing the run. Return to Intake to request a spec revision or approve a draft.
- While a patch awaits approval, open the latest **Coding** dot to discuss the checked diff and test results. Questions stay in review. For an explicit edit within scope, Codex calls the handoff tool and Span resumes the same thread with write access. Span verifies the repository base and restores the exact checked patch in a fresh worktree on the same branch. An unchanged patch keeps its checks. Edits require fresh Testing and Review evidence before publication. Earlier attempts and delivered work remain read-only.
- In the latest **Testing** conversation, ask what ran or which cases are still unverified. Questions leave the candidate unchanged. Ask to rerun the checks while awaiting review or after a verification failure. When the agent calls the handoff tool, Span restores the same patch, runs the selected check and refreshes verification and review. Each turn keeps its own output.

Span links the Intake conversation to its chat ID and saves worker thread IDs with the run. Codex stores the native conversation, including its inputs and tool results, in the local Codex profile. Completed runs can reopen after a Span API restart. Restarting interrupts active workers. Discarding a run does not delete Codex history. For an older **Intake** dot without a saved thread ID, the first message creates a persistent Codex discussion using the stored ticket and specification. Span uses the stored request as context. It cannot recover missing chat messages. Asking a question leaves the pipeline unchanged. Older dots in later stages retain their read-only transcripts. If the original thread becomes unavailable, Span reports the error and leaves the saved conversation in place.

Codex workers use names like **Factory · Profile page · Coding** with a repair number when applicable. Span substitutes **Task** for unsafe titles.

For automatic grouping, create one section named **Software Factory** in Codex Desktop. Existing sessions stay where they are until you move them or reopen a worker through Factory.

When Factory starts, resumes or forks a worker, it places the verified thread in **Software Factory** if Codex confirms the thread has no current section. Factory leaves pinned and already grouped threads alone. It skips placement if the section is missing or ambiguous, or if the worker’s section is unknown.

Once Span saves a successful delivery or an explicit discard, it tries to archive verified, inactive worker threads from every attempt. It skips busy or shared threads and never archives your Intake chat. Pending reviews, blocked work, failures and cancellations stay visible. Reopening a saved visit or forking a repair can restore its archived source. These best-effort operations do not create another run or change the delivered branch.

### Testing recordings

**Agent settings → Testing → Test and record offline web previews** enables the `run_playwright` tool.
For UI work, Testing submits an ordered flow against an HTML entry in the candidate snapshot.
Use `expect_enabled` or `expect_disabled` for button state, `expect_text` for displayed output,
and `expect_value` for input, textarea and select values.
The browser needs static HTML and ready-to-serve assets. Span starts a fresh offline browser, with no personal
profile, service worker, dev server or project dependency installation. Only use synthetic data in tests.

Open the Testing dot to expand the runner output or play a recording under the corresponding reply. Each replay shows the viewport and step count. Testing can request a desktop (1280 × 800) or mobile (390 × 844) viewport. The tool result contains the local `test.webm` path.
Copy videos you want to keep before the system clears temporary files.
If Testing uses `expect_value` on a button or output, Span can offer one correction in the same
Testing turn. Testing must replay the full flow against the same candidate. Only the incompatible
matcher and its associated state argument may change. Both recordings remain in the tool history.
A genuine assertion failure keeps the video and prevents a passing verdict. A missing browser or unusable preview blocks the check. Follow-up chats
cannot launch the browser. This optional tool runs separately from the selected Git, Node or npm check.

## Parallel runs and waiting tasks

Each board defaults to four parallel runs. The **Active runs** row appears only while tasks are running or waiting.
The Factory API accepts limits from 1 to 10. Raising the limit immediately fills available slots
from the queue. Lowering it leaves running jobs alone until the active count drops below the new limit.

Choose **+ New intake** at the top right to open a fresh Intake conversation.
Factory page context stays attached in new and reopened Intake chats, including older drafts.
Use **@** to add or remove individual ticket and repository references. This leaves the page context intact.
To start from a ticket, choose **Run existing task** (the play icon), select an open task and repository, and review the workflow and quality check.
Use **Run with Codex** for direct work or **Discover context** for Spec Kit. At capacity, use
**Queue run**. Only explicitly submitted tasks can start. Tasks may share a repository but cannot
already be running or waiting. Waiting tasks keep the submitted ticket, repository selection,
check, workflow, intake and agent settings. They have no worker or private checkout yet.

The **Active runs** row also shows the waiting count. Select an active title to follow
that conversation, or open a particular visit in Sessions. **Cancel run** stops only that run.
The numbered list shows the oldest waiting task first. **Cancel** beside a waiting task removes
only that submission. When a run finishes, fails, stops or reaches review, Factory starts the
oldest eligible submission. It rechecks that the ticket is open and unchanged and the repository
is still available. Invalid submissions fail without holding up the rest.

Planning, Coding, checks, repairs, live Coding or Testing discussions and Delivery use a slot.
Parallel Coding and test planning within one run still use **one** slot. A pending spec or patch
review uses none. Resuming work or approving a patch needs a free slot and is never queued.
Starting Coding creates the local branch. Publishing requires a separate approval in Review.

The personal workspace's `/factory` response includes `runLimit`, `queue` in submission order
and `runs`. Send `PUT /factory/limits` with `{"runLimit":4}`, `POST /factory/runs` for a new
submission, or `DELETE /factory/queue/{id}` with `{}` for waiting cancellation. Writes require
the workspace ETag in `If-Match` and the board version in `X-Factory-Version`. On a stale write,
refresh and review the latest state before submitting again.

## Spec Kit workflow

Open **Agent** in **Software factory** and describe the change. Use **@** to identify a ticket
or repository. Intake proposes how the change should work. Answer questions in the same chat
and refine the proposal until it fits.

When you agree with the whole proposal, Intake prepares the task list automatically. For example,
after discussing a CSV export you could say “That works for me. Keep the filters as we discussed.”
If you only want to see the design, ask for a draft without tasks. A question about an alternative
or an answer to one detail leaves room for further discussion.

For a registered checkout, Intake submits the draft request directly. If the repository needs a local
checkout, **Clone and generate spec** or **Clone and prepare tasks** authorizes the download from GitHub. Declining leaves the
board unchanged. You can register an existing checkout in **Integrations → Repositories**.

Expand **Worked for…** to inspect tool calls. Intake explains the completed design in chat.
Open a file in the changes list to inspect the draft. Answer a question or request a revision in
the same conversation. If Intake discovers an unresolved decision, it asks before preparing tasks.
For a saved draft, you can agree in chat or choose **Agree with design** in the detailed review.
Adding tasks keeps the design version unchanged. Changing the design sets aside its previous
checklist. Agreeing to the complete revised design prepares a fresh checklist.

Choose **Review tasks** to expand the checklist inside the reply that produced it. Keep asking
questions or requesting changes in the same composer. Later replies appear below that checklist.
A revised proposal gets its own reply, and only the latest checklist can be approved. You can
also reopen the conversation from **Sessions**. Choose **New intake** to start a separate thread.
**Tasks** shows the saved checklist in order. **Requirements** shows which task lines name
each requirement ID. A specification ID mentioned only in a heading or note has no linked task.
These links help you inspect the plan. They do not establish that a requirement has been tested.
**Analysis** shows the planner’s consistency and risk assessment. You can still request a revision in chat.

To begin implementation, ask in chat or choose **Start Coding and Testing…** below the checklist.
Both paths show one confirmation above the message box. It stays visible as you scroll the chat.
Check the ticket, repository, base commit and checks. Expand the task count or design version to
inspect either one. Typing a follow-up disables approval. **Keep discussing** returns to your
draft in the same thread. **Approve & start**
starts both agents for that revision. Coding starts on a dedicated local branch. The patch stays local until you approve publication in Review.

Intake text is saved with the draft and passed to Codex as additional requirements. The API accepts
`specKit: true` and optional `intake` text up to 3,000 bytes on run creation. Clients that omit both
retain the direct workflow.

The API uses a separate snapshot number for each saved result so an earlier review cannot approve
newer tasks. A combined design and task request uses `designAgreed: true` on creation or revision.
This flag applies to that request only. Execution always requires a separate approval.

The ring shows all sessions by default. Filter by creation time or open **Session history** to
recover a session after reloading the page. Hover a dot to trace the entire session. Select it to
open the Sankey chart and resume that visit in the floating Agent chat. Select a stage in the
chart to open its details below the conversation. Links from Knowledge and Session history
open the same chat. Double-click a dot to restore the previous view. **Needs you** lists patch reviews, requests to return to Coding and failures in the selected period. Each session appears once.
Minimizing Agent leaves work running. Saved chat transcripts never re-execute intake actions.

1. **Discover context** starts a restricted planning turn on a disposable copy. The factory uses
   [GitHub Spec Kit v1.5.1](../THIRD_PARTY.md#github-spec-kit) document templates and workflow
   excerpts bundled in the API. No global CLI installation, bootstrap, external skills or hooks are
   needed. Existing project rules and a committed `.specify/memory/constitution.md` inform the turn.
   Expand the ticket and checkout to verify the inputs. Same-project documents are local
   references for the reviewer. Span does not automatically send them to Codex. Research and
   file names from the proposed tasks appear when Codex returns the documents.
2. In Agent, expand **Full specification and plan** for the original documents and earlier drafts.
   Reply in chat to discuss a question or request changes. To answer a set of questions together, click a choice, press its number while the question has focus, or select **Other** for a custom answer. Expand **Specification details** to inspect the draft. Use **Next** and **Back** to move between questions. **Skip** lets the agent decide the current question. Skipping the last question immediately requests a revised spec with your earlier answers. The agent is asked to record each assumption and its rationale under **Assumptions**. **Close questions** or **Esc** keeps the agent waiting without sending anything. Use **Resume questions** to return to your draft. **Update spec** submits your answers and starts a revision immediately. Recommendations are optional. Unsent chat messages stay with the conversation when you switch sessions.
   Waiting for input releases the worker.
3. **Approve & start** starts Coding and Testing together for the latest approved
   revision. Open questions block this step. If the ticket or local HEAD changed, start a fresh run.
   Coding implements the approved tasks in a dedicated worktree. Testing plans acceptance cases in a
   separate read-only snapshot of the same base. Disabling **Read specification** limits the planner
   to ticket and permitted source context. It must report any coverage gaps.
   The ring shows two paths from Intake. Both dots open the task conversation.
   Span waits for both agents before running checks on the candidate. The Testing dot keeps the plan
   and the subsequent verification turn together. Each repair reuses the original plan with the new patch.
   Cancelling interrupts both agents. A failure in either stops the run. Direct runs keep their sequential workflow.
4. After checks pass, a separate Codex turn compares the diff and test output with the approved
   requirements and tasks. Choose **Review patch** in chat to inspect the full diff, test results
   under **Checks** and **Spec → Coverage review**. A defect can trigger another coding turn.
   Choose **Approve & create PR**, verify the target and reviewed commit, then confirm
   **Push & create PR** in the same chat. Use **Approve locally** for local delivery. **Go back** leaves the patch pending.

### Automatic repairs

Span can request up to three automatic repairs. Each repair forks the previous Coding thread so the new dot inherits its context and the earlier dot keeps its own conversation. Testing and Review share that limit and the original 30-minute budget. You can cancel during a repair. The ticket, checkout base, approved specification and chosen checks stay fixed.

- If the runner reports a failing test, Coding receives the failure output, candidate patch and previous attempts. Span stops for missing dependencies, permission problems, timeouts and unrecognized exits. Git-only checks have no test runner.
- After passing checks, a Spec Kit reviewer can return a concrete defect for repair. A blocked review requires human input. Direct runs also get an independent review of their checked patch.
- Each new candidate runs the original checks in a fresh copy. Span stops on a repeated candidate, protected file changes or an exhausted repair budget.

The ring keeps each visit and draws the path back to Coding. Open the session and expand a repair to see the earlier summary and feedback. Changes and Checks show the latest candidate. Publishing the repaired commit still requires your approval.

### When Review needs input

If Review asks for help or returns a blocked verdict, open **Awaiting input** to read the
question or feedback. **Return to Coding** opens the latest Coding conversation on the same
run and attempt. This requires a saved thread and a checked patch, tree and results. An
interrupted review or connection error does not qualify.

Questions are read-only. Explicitly request an in-scope correction to resume editing. An unchanged
patch or failed handoff stays blocked. Span keeps the previous evidence until it checks a replacement,
then requires fresh Testing and Review before you can approve Delivery.

### Native Codex implementation

For approved Spec Kit runs, Span calls GitHub’s [Codex integration](https://github.com/github/spec-kit/blob/v1.5.1/docs/integrations/codex.md)
with `$speckit-implement` and an explicit App Server skill input. The API bundles the official
generated skill and Bash prerequisites. A global Specify installation is unnecessary.
Intake and the coverage review still use structured Codex turns. Direct runs skip the skill.

Span stores the approved revision in ClickHouse. In the temporary Coding worktree it writes
`spec.md`, `plan.md`, `tasks.md`, `research.md` and `analysis.md` under `specs/001-span`.
That path must be available. Span temporarily replaces the copy’s `.agents` and `.specify`
directories, carries over a regular constitution file and enables the bundled implementation
skill. No repository extension hooks are installed. Codex works through the checklist in one turn.
If the skill cannot load or the approved tasks are missing, rewritten or unchecked, the run stops.

Before inspecting the patch, Span removes the generated files and restores the original directories.
The developer’s working tree remains untouched. The original request, revision history, feedback,
patch and check output can be sent to Codex for these turns. Leave sensitive information out of
requests, feedback and test logs.

## Execution and review

Span takes a clean snapshot of the repository's local HEAD at preparation time. Staged edits, working edits, ignored dependencies and untracked files stay out of the snapshot. The worker receives a temporary source directory with Git metadata kept separately. Span verifies the restricted permission profile before starting the turn. The worker uses scoped local tools for this ticket. It has no external MCP access, shell network access or escalation. You can leave the page during a run. The API must stay open.

Every run checks the staged patch for whitespace errors and conflict markers. Choose an additional test if the project supports one.

| Check | Scope |
| --- | --- |
| Git patch check only | No project tests. Use this for documentation or projects with separate validation. |
| Git + node --test | Run Node's test discovery. An empty suite fails the check. |
| Git + npm test | Run the project's test script. The script must work in a fresh offline copy. |
| Autonomous (`check: "auto"`) | Use the pinned repository plan plus checks for the complete staged diff. Explicit opt-in for Direct or Spec Kit; no change to defaults. |

Tests run from a second copy of the candidate tree without dependency installation. The current runner works best with self-contained tests. Span limits each active planning or implementation job to 30 minutes and single Node/npm selections to three minutes. It supports reviewable UTF-8 patches up to 128 KiB. Split larger tasks before retrying.

### From Coding to a pull request

Intake reads a snapshot. When Coding starts, Span creates a linked Git worktree and a local `span/<run-id>` branch at the recorded base. The developer checkout, staged changes and untracked files stay untouched. Coding and automatic repairs share the worktree. Testing and Review inspect clean snapshots of the candidate. After checks and review pass, Span removes the worktree and saves the checked tree as a single commit on the branch. A requested edit reuses that branch and requires fresh checks.

Open **Review patch** to inspect the full diff and check results. For a GitHub origin with a named base branch, **Approve & create PR** shows the repository, base and feature commit. Confirm **Push & create PR** to publish. Span uses the signed-in GitHub profile for this workspace. Select the repository in GitHub Integrations, keep sync active and ensure that account can push and open PRs. The PR uses the task title and Delivery report. Span never merges or deploys the change.

The PR request sends the visible repository, base branch, commit and tree to `POST /runs/{id}/pull-requests`. Span checks the revision, verification evidence and local branch again. The remote base must match the tested commit. A different remote feature tip blocks publication. If the push succeeds but PR creation fails, return to Review and retry. Span can reuse the same remote commit and matching open PR. Check GitHub before retrying an interrupted delivery. The saved PR number restores the link after reload.

**Approve locally** uses the offline `/approval` action. Local-only repositories, detached bases and older reviews without a saved feature commit use this path. Older reviews create the branch on local approval. **Discard** removes the saved patch and output and attempts to delete only an unchanged, unused local Factory branch. **Cancel run** interrupts ongoing implementation. Neither action deletes remote branches or PRs.

### Autonomous checks

Intake records an ordered plan against the base commit. Testing compares the whole candidate to that base, even after repair. Expand **Autonomous plan** in Intake or the rows in Testing and Review for applicability, required checks, reasons, elapsed time and bounded output. Each verification has a tree and generation. A rerun needs fresh check results except for the recording retry described above. Testing, required recordings and Review must pass again. Missing, interrupted or stale proof blocks approval and Delivery.

Span checks Git hygiene and protects baseline scripts, configuration and suites. It runs root `npm test` or Node tests, the architecture/gallery suites where present, the typecheck script or local TypeScript compiler, the production build script or local Vite, and `cargo test --locked --offline` for root and backend manifests. It does not install packages. Use regular committed source files, not tracked secrets, symlinks, local dependencies or prebuilt dist previews. Treat changes to verification inputs or dependency versions as separate reviewed setup work.

When a UI change also touches a Rust handler under `backend/src/http/` and the backend Cargo check applies, add a new Rust test named `integration_<behavior>` that calls the production handler or service. Factory matches new test names against passing Cargo output before log truncation. Review checks the assertions, access controls and real wiring. A simulated journey demonstrates UI behavior only.

Integrity pins existing conventional suite files and literal file arguments in root npm `pretest`, `test` and `posttest` scripts. Add coverage in new files. In Cargo projects (up to 64 MiB of Rust source), it also checks individual inline `#[test]` and namespaced `#[…::test]` items by file and exact source. Production code in the same module can change without changing those tests. This static check does not resolve shell expansions, globs, indirect imports, generated tests or the effects of changes to enclosing modules, conditional compilation or helpers. Review those separately.

Configure the API host **before** launching a run. Use a trusted, credential-free, read-only provision outside all checkouts:

- Set `SPAN_FACTORY_DEPS` to an absolute directory. Under it, provision a folder named for the full pinned base commit, containing `node_modules/` matching the lockfile (including dev and platform packages), and/or `cargo/registry/index/` and `cargo/registry/cache/` with the matching offline crates. Only internal relative npm bin links are supported. Do not point to a personal package manager home. No private registry settings, tokens, auth files or build caches.
- Set `SPAN_FACTORY_RUST_TOOLCHAIN` to the installed toolchain directory containing `bin/cargo`, `bin/rustc`, `bin/rustdoc` and `lib/rustlib`, **not** the rustup or Cargo home. Its bin takes precedence over Homebrew for Rust tests. On macOS install the Command Line Tools with the MacOSX SDK. Only that tools directory and the selected toolchain are added as read-only paths for Rust.
- Each command starts with a new staged snapshot, copied offline dependencies, cleared environment, disposable home and temp directory and the offline Codex sandbox. Git ignores host system and global configuration. Allow five minutes per command, fifteen for Cargo, within the overall run limit. Only a transient sandbox spawn interruption gets one retry. Empty or skipped-only suites, missing setup, cancellation and timeouts do not pass. Correct setup and rerun Testing or start a new run. Demonstrated failures go through the existing guarded repair limit.

UI changes require the trusted **run_playwright** tool. Use a static entry or the path **relative to fresh production dist**, not a dev server. Span replays the flow on desktop and mobile in light and dark contexts. Span's Factory preview uses `index.html` with an empty IC workspace and synthetic read-only GET responses. A missing preview or unusable recording cannot establish a pass. Keep recordings until delivery. Backend changes flag a separate **unverified** REST latency gap: use isolated QA with representative real-storage reads and writes, report median, p95, maximum and misses at **200 ms** (strictly below target). No live API, write or latency benchmark is run by this offline check.

## Delivery retries

After Review approval, a confirmed Codex HTTP 429 during release-note preparation triggers up to
two automatic retries. Span waits 60 seconds before the first retry and 120 seconds before the
second. The waits count toward the existing five-minute Delivery timeout. Progress appears in
the Delivery chat and run activity. The same reviewed patch, check results and approval are reused.
Publication starts only after Delivery passes. Other errors or exhausted retries return the
run to Review.

## State and recovery

Reloading restores active and waiting tasks. Each tab streams at most two active runs, prioritizing
the selected run. With more than two active runs, it also refreshes the full board every two seconds. Parallel Coding and Testing in the same run share one 30-minute implementation budget. Factory keeps up to 12 runs, protecting active jobs and pending reviews. Waiting submissions do not take history slots. If all 12 are protected, the queue waits until a row can be reused, for example after approval or discard. Each role stores run snapshots in its local ClickHouse sync log, including repository paths, task titles, patches, summaries, test output and recent activity. Discarding or unregistering does not erase older snapshots. After an API restart, only waiting submissions dispatch automatically. Previously active work appears interrupted and is not replayed. Interrupted discussions retain the last saved candidate. An interrupted approval returns to review. Check the named branch before retrying.

## Verification

With ClickHouse running, run `npm run build`, `cargo build --release --manifest-path backend/Cargo.toml` and `node tests/factory-browser.mjs` from the repository root. The browser test uses a disposable Git repository and temporary ClickHouse databases on the isolated API. It simulates the App Server turns and runs the actual sandboxed Node check and Playwright preview. See [recording instructions](../tests/factory-evals.md). It reports request count, median, p95, maximum milliseconds and misses at 200 ms for each measured route. Event timing measures the first streamed update.

## Remote worker on macOS

The Mac running the API owns Intake, the task queue, the feature branch, checkpoints, approvals and Delivery. It can delegate Coding, Testing and Review to a trusted Apple Silicon Mac over SSH. The activity log identifies remote runs. Progress, steering, test results and recordings use the same conversation. The API checks the returned patch against the candidate tree before saving the reviewed commit locally.

### Setup

Use a trusted account on the worker with a verified SSH host key, noninteractive key authentication, Command Line Tools, Python 3, Homebrew Node at `/opt/homebrew/bin/node` and a signed-in Codex app. Both Macs need compatible macOS versions. On the coordinator, install the locked npm dependencies and prepare the Cargo cache for an offline build. From the repository root, replace the example SSH destination with your own.

```sh
export SPAN_FACTORY_WORKER=worker@mini.local
export SPAN_FACTORY_RUST_TOOLCHAIN="$(rustc --print sysroot)"
export SPAN_FACTORY_REMOTE_REPOS="$(git rev-parse --show-toplevel)"
bash server/install-factory-worker.sh
```

The installer builds the binary, copies the launcher, Playwright and Rust toolchain, and provisions the Chromium headless shell. Use the same source revision for the API and worker. The worker starts on demand in `~/.local/share/span-factory`. It needs no additional listening port. Install updates while idle.

For projects with dependencies, provision trusted, credential-free offline bundles in `~/.local/share/span-factory/deps/<base>/` on the worker. Use the full 40-character Git base commit for the directory name. Include the required `node_modules` and Cargo `cargo/registry/index` and `cargo/registry/cache` directories matching that revision. Reprovision when the base changes. Each job uses fresh build output.

Start the API with the exported variables in its process environment. For a launch agent, put them in its environment before loading it. The repository list accepts colon-separated absolute paths matching registered checkouts exactly. Unlisted projects stay local. Existing local runs stay local on resume. A remote run requires its original destination on resume. If the worker is unavailable or busy, retry when available. To disable new remote work, drain existing remote runs and remove the remote configuration before restarting the API.

### Trust and limits

- The worker receives the pinned commit and its tree, job instructions, run state, relevant Knowledge, and any candidate patch. Review retries can also transfer earlier recordings. Committed files may contain sensitive material. Use only repositories and accounts approved for that host. SSH agent forwarding is disabled. The Git transfer omits history, checkout configuration and uncommitted working files.
- The launcher uses a private temporary directory and removes it on normal exit. Codex session history may remain on the worker. The coordinator retains the conversation and evidence under normal Factory retention rules.
- One job holds the worker lock. The launcher runs at lower priority. Compiler and test parallelism settings target six workers. The worker samples process-tree RSS every two seconds and cancels above 12 GiB. These are soft limits. The Git pack limit is 256 MiB, with a 32 MiB limit per JSON frame or recording.
- The coordinator must stay awake and connected. Loss of the control channel cancels work. Check the last saved checkpoint before retrying.

See the [worker benchmark](factory-worker-benchmark.md) for reproducible verification and a separate Codex smoke test.
